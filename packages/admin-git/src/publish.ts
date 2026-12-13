import type { PublishAdapter, PublishPlan, PublishResult, RemoteVersionHead, VersionCommit } from '@albaz/admin-core'
import { GitAdapter, git, messageOf, exitCodeIs } from './git'
import { GitAdapterError } from './errors'

export interface GitPublishOptions {
  remote?: string
  branch?: string
}

export interface GitPublishPlan extends PublishPlan {
  remote: string
  branch: string
  sourceBranch: string
  remoteRevision: string | null
  commits: readonly VersionCommit[]
}

/** A push target is a named remote and an exact branch, never a wildcard refspec. */
export class GitPublishAdapter implements PublishAdapter<GitPublishPlan> {
  readonly repository: GitAdapter
  readonly options: GitPublishOptions

  constructor(repository: GitAdapter, options: GitPublishOptions = {}) {
    this.repository = repository
    this.options = options
  }

  private async run(args: readonly string[], signal?: AbortSignal): Promise<string> {
    try { return (await git(this.repository.root, args, signal)).toString('utf8').trimEnd() }
    catch (cause) { throw new GitAdapterError('git_publish_failed', messageOf(cause), { cause }) }
  }

  private async ready() {
    await this.repository.assertNoOperation()
    const status = await this.repository.status()
    if (! status.branch || ! status.head) throw new GitAdapterError('git_publish_no_head', 'Check out a branch with a commit before publishing')
    if (! status.clean) throw new GitAdapterError('git_publish_dirty', `Commit changes in the data directory before publishing:\n${status.files.map(file => file.path).join('\n')}`)
    return { branch: status.branch, head: status.head }
  }

  private async target(sourceBranch: string | null, forPublication = true) {
    const readConfig = async (key: string) => {
      try { return (await git(this.repository.root, ['config', '--get', key])).toString('utf8').trimEnd() }
      catch (cause) {
        if (exitCodeIs(cause, 1)) return undefined
        throw new GitAdapterError('git_publish_failed', messageOf(cause), { cause })
      }
    }
    const upstreamRemote = sourceBranch === null ? undefined : await readConfig(`branch.${sourceBranch}.remote`)
    const remote = this.options.remote ?? upstreamRemote
    const upstream = sourceBranch === null ? undefined : await readConfig(`branch.${sourceBranch}.merge`)
    const branch = this.options.branch ?? (remote === upstreamRemote && upstream?.startsWith('refs/heads/') ? upstream.slice('refs/heads/'.length) : undefined)
    if (! remote || remote === '.') throw new GitAdapterError('git_publish_target_required', 'Configure a remote and branch or set the current branch upstream')
    if (remote.startsWith('-') || ! (await this.run(['remote'])).split('\n').includes(remote)) throw new GitAdapterError('git_publish_target_invalid', `Unknown Git remote: ${remote}`)
    if (! branch) throw new GitAdapterError('git_publish_target_required', 'Configure a branch for this remote')
    await this.run(['check-ref-format', `refs/heads/${branch}`])
    if (forPublication) {
      // A distinct push URL would make a fetch-based plan compare the wrong repository.
      const fetchUrl = await this.run(['remote', 'get-url', '--all', '--', remote])
      const pushUrl = await this.run(['remote', 'get-url', '--push', '--all', '--', remote])
      if (fetchUrl !== pushUrl || pushUrl.includes('\n')) throw new GitAdapterError('git_publish_target_invalid', 'Publishing requires one remote with matching fetch and push URLs')
    }
    return { remote, branch }
  }

  private async remoteRevision(remote: string, branch: string, signal?: AbortSignal): Promise<string | null> {
    const ref = `refs/heads/${branch}`
    const advertised = await this.run(['ls-remote', '--refs', '--', remote, ref], signal)
    const entry = advertised.split('\n').find(line => line.endsWith(`\t${ref}`))
    if (! entry) return null
    return entry.split('\t')[0]
  }

  async remoteHead(source: RemoteVersionHead['source'], signal: AbortSignal): Promise<RemoteVersionHead | null> {
    const { branch: sourceBranch } = await this.repository.status()
    const target = await this.target(sourceBranch, source === 'publication').catch(cause => {
      if (source === 'upstream' && cause instanceof GitAdapterError && cause.code === 'git_publish_target_required') return undefined
      throw cause
    })
    if (! target) return null
    const { remote, branch } = target
    return { source, target: `${remote}/${branch}`, revision: await this.remoteRevision(remote, branch, signal) }
  }

  async trackingRef(sourceBranch: string | null, upstream: string | null): Promise<string | null> {
    if (! this.options.remote && ! this.options.branch) return upstream
    const { remote, branch } = await this.target(sourceBranch, false)
    return `refs/remotes/${remote}/${branch}`
  }

  async publicationTarget() {
    const { branch: sourceBranch } = await this.repository.status()
    return this.target(sourceBranch, false)
  }

  async pendingPostCount(signal: AbortSignal): Promise<number | null> {
    const { branch: source, head } = await this.repository.status()
    if (! source || ! head) return null
    const { remote, branch } = await this.target(source)
    const revision = await this.remoteRevision(remote, branch, signal)
    if (revision === head) return 0
    if (revision) {
      // The article list must not fetch. If this remote tip isn't known locally, the count is unknown.
      const exists = await git(this.repository.root, ['cat-file', '-e', `${revision}^{commit}`], signal).then(() => true, cause => {
        if (exitCodeIs(cause, 128)) return false
        throw cause
      })
      if (! exists || ! await this.repository.isAncestor(revision, head)) return null
    }
    return this.repository.changedPostCount(head, revision ?? undefined)
  }

  async plan(): Promise<GitPublishPlan> {
    const source = await this.ready()
    const { remote, branch } = await this.target(source.branch)
    let remoteRevision = await this.remoteRevision(remote, branch)
    if (remoteRevision) {
      // Fetch the exact target, without modifying any local branch or fetching tags.
      await this.run(['fetch', '--no-tags', '--no-recurse-submodules', '--no-prune', '--refmap=', '--', remote, `refs/heads/${branch}`])
      remoteRevision = await this.repository.resolveRef('FETCH_HEAD')
      try { await git(this.repository.root, ['merge-base', '--is-ancestor', remoteRevision, source.head]) }
      catch (cause) {
        if (exitCodeIs(cause, 1)) throw new GitAdapterError('git_publish_non_fast_forward', 'Remote branch is ahead or diverged; integrate its changes before publishing')
        throw new GitAdapterError('git_publish_failed', messageOf(cause), { cause })
      }
    }
    const range = remoteRevision ? `${remoteRevision}..${source.head}` : source.head
    // Do not scope this log to data paths: push publishes the entire branch.
    const output = await this.run(['log', '-z', '--format=%H%x00%aI%x00%s', range, '--'])
    const parts = output.split('\0')
    const commits: VersionCommit[] = []
    for (let index = 0; index + 2 < parts.length; index += 3) commits.push({ hash: parts[index], date: parts[index + 1], subject: parts[index + 2] })
    return { target: `${remote}/${branch}`, revision: source.head, reader: await this.repository.reader(source.head), commits, remote, branch, sourceBranch: source.branch, remoteRevision }
  }

  async publish(plan: GitPublishPlan): Promise<PublishResult> {
    const source = await this.ready()
    const { remote, branch } = await this.target(source.branch)
    if (source.head !== plan.revision || source.branch !== plan.sourceBranch || remote !== plan.remote || branch !== plan.branch) throw new GitAdapterError('git_publish_plan_stale', 'Branch or publishing target changed; prepare a new publication')
    const remoteRevision = await this.remoteRevision(remote, branch)
    if (remoteRevision !== plan.remoteRevision) throw new GitAdapterError('git_publish_plan_stale', 'Remote branch changed; prepare a new publication')
    const result = { target: plan.target, revision: plan.revision }
    if (remoteRevision === plan.revision) return { ...result, state: 'unchanged' }
    await this.run(['-c', `remote.${remote}.mirror=false`, 'push', '--porcelain', '--no-force', '--no-follow-tags', '--recurse-submodules=no', '--', remote, `${plan.revision}:refs/heads/${branch}`])
    return { ...result, state: 'published' }
  }
}
