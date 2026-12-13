import { randomUUID } from 'node:crypto'
import type { CommitRewordPlan, CommitRewordResult } from '@albaz/admin-core'
import type { AdminReword } from '@albaz/schema'
import { GitAdapterError } from './errors'
import { GitAdapter, git, messageOf } from './git'
import { suggestCommitMessage } from './mutation'

const stale = () => new GitAdapterError('git_reword_stale', 'The branch or its HEAD changed. Review the history again.')
const nonLinear = () => new GitAdapterError('git_reword_non_linear', 'Cannot reword a range containing merge commits')
const alreadyShared = (ref: string) => new GitAdapterError('git_reword_shared', `This commit is already shared or tagged (${ref})`)

const inspect = async (adapter: GitAdapter, hash: string, expected?: Pick<AdminReword, 'head' | 'branch'>) => {
  await adapter.assertNoOperation()
  const { head, branch } = await adapter.status()
  if (expected && (expected.head !== head || expected.branch !== branch)) throw stale()
  if (! head || ! branch) throw new GitAdapterError('git_reword_branch_required', 'Check out a branch before editing a commit message')
  const text = async (...args: string[]) => (await git(adapter.root, args)).toString('utf8').trimEnd()
  if (await text('rev-parse', '--is-shallow-repository') === 'true') throw new GitAdapterError('git_reword_shallow', 'Reword needs a full Git clone')
  if (await text('for-each-ref', '--count=1', 'refs/replace/')) throw new GitAdapterError('git_reword_replaced', 'This repository has Git replacement refs; use Git directly to rewrite its history')
  const gitState = await text('status', '--porcelain', '--untracked-files=normal')
  if (gitState) throw new GitAdapterError('git_reword_dirty', 'Commit or put aside worktree and staged changes before rewording')
  if (await adapter.resolveRef(hash).catch(() => null) !== hash || ! await adapter.isAncestor(hash, head)) throw stale()
  const rows = (await text('rev-list', '--parents', '--ancestry-path', '--reverse', `${hash}..${head}`, '--')).split('\n').filter(Boolean)
  const first = (await text('rev-list', '--parents', '-n', '1', hash, '--')).split(' ')
  const hashes = [hash]
  if (first.length > 2) throw nonLinear()
  for (const row of rows) {
    const [commit, parent, merge] = row.split(' ')
    if (merge || parent !== hashes.at(-1)) throw nonLinear()
    hashes.push(commit)
  }
  if (hashes.at(-1) !== head) throw nonLinear()
  // Check local tracking refs and tags as well as what configured remotes advertise now.
  const references = (await text('for-each-ref', `--contains=${hash}`, '--format=%(refname)', 'refs/remotes/', 'refs/tags/')).split('\n').filter(Boolean)
  if (references.length) throw alreadyShared(references[0])
  const signal = AbortSignal.timeout(12_000)
  for (const remote of (await text('remote')).split('\n').filter(Boolean)) {
    try {
      const fetchUrls = await text('remote', 'get-url', '--all', '--', remote)
      const pushUrls = await text('remote', 'get-url', '--push', '--all', '--', remote)
      for (const url of new Set([...fetchUrls.split('\n'), ...pushUrls.split('\n')])) {
        const refs = new Map<string, string>()
        const advertised = (await git(adapter.root, ['-c', 'protocol.ext.allow=never', 'ls-remote', '--', url], signal)).toString('utf8')
        for (const row of advertised.trimEnd().split('\n').filter(Boolean)) {
          const [oid, ref] = row.split('\t')
          // Annotated tags have a separate peeled entry. Prefer the target.
          refs.set(ref, oid)
        }
        const checked = new Set<string>()
        for (const [ref, oid] of refs) {
          if (refs.has(`${ref}^{}`)) continue
          if (checked.has(oid)) continue
          checked.add(oid)
          const tip = await adapter.resolveRef(oid).catch(() => null)
          if (! tip) throw new GitAdapterError('git_reword_remote_unknown', `Fetch ${remote} and its tags before rewording; ${ref} is not known locally`)
          if (await adapter.isAncestor(hash, tip)) throw alreadyShared(`${remote}: ${ref}`)
        }
      }
    }
    catch (cause) {
      if (cause instanceof GitAdapterError) throw cause
      throw new GitAdapterError('git_reword_remote_unknown', `Cannot verify unpublished history on ${remote}`, { cause })
    }
  }
  const commits = []
  for (const [index, revision] of hashes.entries()) {
    const object = await git(adapter.root, ['cat-file', 'commit', revision])
    const separator = object.indexOf('\n\n')
    const headers = object.subarray(0, separator)
    const headerText = headers.toString('utf8')
    const parent = index ? Buffer.from(`\nparent ${hashes[index - 1]}\n`) : undefined
    if (separator === -1 || ! headerText.split('\n').every(line => /^(tree|parent|author|committer) /.test(line)) || parent && headers.indexOf(parent) < 0) {
      throw new GitAdapterError('git_reword_commit_unsupported', 'Cannot reword a range containing signed commits or extra Git commit headers')
    }
    commits.push({ headers, parent, body: object.subarray(separator + 2) })
  }
  const plan: CommitRewordPlan = {
    branch, head, hash, count: hashes.length, message: commits[0].body.toString('utf8').trimEnd(),
    suggestion: suggestCommitMessage(await adapter.commitChanges(hash)),
  }
  if (plan.suggestion) {
    const firstBreak = plan.message.indexOf('\n')
    let body = firstBreak < 0 ? '' : plan.message.slice(firstBreak + 1).replace(/^(?:[\t ]*\r?\n)+/, '')
    const generated = plan.suggestion.split('\n\n')[1]
    // Do not duplicate an exact list already produced by the automatic mode.
    if (generated && (body === generated || body.startsWith(`${generated}\n\n`))) body = body.slice(generated.length + 2)
    if (body) plan.suggestion += `\n\n${body}`
  }
  return { plan, commits }
}

export const planCommitReword = async (adapter: GitAdapter, hash: string): Promise<CommitRewordPlan> => (await inspect(adapter, hash)).plan

export const rewordCommit = async (adapter: GitAdapter, hash: string, command: AdminReword): Promise<CommitRewordResult> => {
  const { plan, commits } = await inspect(adapter, hash, command)
  const next = command.message ?? plan.suggestion
  if (! next) throw new GitAdapterError('git_reword_no_suggestion', 'This commit does not have an automatic blog message')
  if (next === plan.message) return { state: 'unchanged', hash, head: plan.head }
  const message = Buffer.from(`${next}\n`)
  let previous: string | undefined
  let first: string | undefined
  for (const commit of commits) {
    const headers = Buffer.from(commit.headers)
    if (previous && commit.parent) headers.write(previous, headers.indexOf(commit.parent) + '\nparent '.length, 'ascii')
    const data = Buffer.concat([headers, Buffer.from('\n\n'), first === undefined ? message : commit.body])
    previous = (await git(adapter.root, ['hash-object', '-t', 'commit', '-w', '--stdin'], undefined, data)).toString('ascii').trim()
    first ??= previous
  }
  const ref = `refs/heads/${plan.branch}`
  const backupRef = `refs/albaz/reword/${randomUUID()}`
  await adapter.assertNoOperation()
  const current = await adapter.status()
  if (current.branch !== plan.branch || current.head !== plan.head) throw stale()
  try {
    await git(adapter.root, ['update-ref', '-m', 'albaz: reword commit', '--stdin'], undefined,
      `start\ncreate ${backupRef} ${plan.head}\noption no-deref\nupdate ${ref} ${previous} ${plan.head}\ncommit\n`)
  }
  catch (cause) { throw new GitAdapterError('git_reword_ref_failed', `Could not update the branch or create its backup: ${messageOf(cause)}`) }
  return { state: 'rewritten', hash: first!, head: previous!, backupRef }
}
