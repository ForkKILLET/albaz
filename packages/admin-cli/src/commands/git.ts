import { openFileSystemAdmin, comparePost, metadataDifferences } from '@albaz/admin-core'
import { MANIFEST_PATH, ManifestV1 } from '@albaz/schema'
import type { ManifestPostV1 } from '@albaz/schema'
import { createTwoFilesPatch } from 'diff'
import pc from 'picocolors'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import { GitAdapter, type GitCommit } from '@albaz/admin-git'
import { formatContentStatus } from '../format'
import { loadUserConfig } from '../config'
import { resolvePager, runPager, type PagerRunner } from '../pager'
import type { PostReference } from '../reference'

export const showGitStatus = async (context: CommandContext) => {
  const adapter = await GitAdapter.open(context.dataDir)
  const git = await adapter.status()
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const content = await admin.getContentStatus()
  const colors = pc.createColors(context.color)
  context.write({ ...content, git }, [
    formatContentStatus(content, { color: context.color }),
    '',
    `Git: ${git.branch ?? '(detached)'}${git.head ? ` (${git.head.slice(0, 12)})` : ' (no commits)'}`,
    `Repository: ${git.root}`,
    `Upstream: ${git.upstream ?? 'none'}`,
    ...(git.ahead !== null ? [`Ahead: ${git.ahead}, behind: ${git.behind} (local tracking ref)`] : []),
    `Working tree: ${git.clean ? colors.green('clean') : colors.yellow('changes pending')}`,
    ...git.files.map(file => `  ${colors.yellow(`${file.index}${file.worktree}`)} ${file.path}`),
  ].join('\n'))
}

export const parseLimit = (value: string): number => {
  const limit = Number(value)
  if (! Number.isSafeInteger(limit) || limit < 1) throw new AdminCliError('git_limit_invalid', 'Limit must be a positive integer')
  return limit
}

interface HistoryOptions { limit: number, pager?: string | boolean }

const showPaged = async (context: CommandContext, options: { pager?: string | boolean }, value: unknown, text: string, pagerRunner: PagerRunner) => {
  if (! context.json && options.pager !== false && (context.isTTY || typeof options.pager === 'string')) {
    const pager = resolvePager(options.pager, (await loadUserConfig()).pager)
    if (pager) {
      try { await pagerRunner(pager, `${text}\n`); return }
      catch { /* Reading succeeded; print directly. */ }
    }
  }
  context.write(value, text)
}

const formatCommits = (commits: readonly (GitCommit & { changes?: string[] })[], color: boolean) => {
  const colors = pc.createColors(color)
  return commits.length ? commits.map(commit => [
    `${colors.yellow(commit.hash.slice(0, 12))}  ${new Date(commit.date).toLocaleString()}  ${commit.subject}`,
    ...(commit.changes ? [`  ${colors.dim(commit.changes.join(', '))}`] : []),
  ].join('\n')).join('\n') : 'No commits'
}

export const showGitLog = async (context: CommandContext, options: HistoryOptions, pagerRunner = runPager) => {
  const adapter = await GitAdapter.open(context.dataDir)
  const commits = await adapter.log(options.limit)
  await showPaged(context, options, { commits }, formatCommits(commits, context.color), pagerRunner)
}

const selectPost = (posts: readonly ManifestPostV1[], reference: PostReference) => posts.find(post => reference.kind === 'id' ? post.id === reference.value : post.route.path === reference.value)

export const showPostLog = async (context: CommandContext, reference: PostReference, options: HistoryOptions, pagerRunner = runPager) => {
  const adapter = await GitAdapter.open(context.dataDir)
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const post = selectPost((await admin.getSnapshot()).manifest.posts, reference)
  if (! post && reference.kind !== 'id') throw new AdminCliError('post_not_found', `Post not found: ${reference.value}; use --id for a removed post`)
  const id = post?.id ?? reference.value
  const history = await adapter.log()
  const commits: (GitCommit & { changes: string[], contentPath?: string })[] = []
  let newer: { commit: GitCommit, post?: ManifestPostV1, blob: string | null } | undefined
  let manifestBlob: string | null | undefined
  let previousPost: ManifestPostV1 | undefined
  const record = (entry: NonNullable<typeof newer>, older?: ManifestPostV1, blob?: string | null) => {
    const changes = entry.post && older ? metadataDifferences(entry.post, older) : entry.post ? ['created'] : older ? ['removed'] : []
    if (entry.post && older && (entry.blob !== blob || entry.post.content.revision !== older.content.revision)) changes.push('content.revision')
    if (changes.length) commits.push({ ...entry.commit, changes, contentPath: entry.post?.content.path ?? older?.content.path })
  }
  for (const commit of history) {
    const hash = await adapter.blobId(commit.hash, MANIFEST_PATH)
    if (hash !== manifestBlob) {
      manifestBlob = hash
      previousPost = undefined
      if (hash) {
        const bytes = await adapter.readBlob(commit.hash, MANIFEST_PATH)
        const input: unknown = JSON.parse(bytes!.toString('utf8'))
        const parsed = ManifestV1.safeParse(input)
        // Stable ID history begins with manifest v1.
        if (! parsed.success) break
        previousPost = parsed.data.posts.find(post => post.id === id)
      }
    }
    const blob = previousPost ? await adapter.blobId(commit.hash, previousPost.content.path) : null
    if (newer) record(newer, previousPost, blob)
    if (commits.length >= options.limit) break
    newer = { commit, post: previousPost, blob }
  }
  if (newer && commits.length < options.limit) record(newer)
  await showPaged(context, options, { id, commits }, formatCommits(commits, context.color), pagerRunner)
}

export const diffGitPost = async (context: CommandContext, reference: PostReference, options: { ref: string, pager?: string | boolean }, pagerRunner = runPager) => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const adapter = await GitAdapter.open(context.dataDir)
  const ref = await adapter.resolveRef(options.ref)
  const reader = await adapter.reader(ref)
  const post = selectPost((await admin.getSnapshot()).manifest.posts, reference) ?? selectPost((await reader.readManifest()).manifest.posts, reference)
  if (! post) throw new AdminCliError('post_not_found', `Post not found: ${reference.value}`)
  const result = await comparePost(admin.repository, reader, post.id)
  const metadata = (entry: typeof result.local) => entry ? `${JSON.stringify(entry.post, null, 2)}\n` : ''
  const diff = [
    createTwoFilesPatch(`${options.ref} metadata`, 'local metadata', metadata(result.remote), metadata(result.local)),
    createTwoFilesPatch(result.remote?.post.content.path ?? '/dev/null', result.local?.post.content.path ?? '/dev/null', result.remote?.content.text ?? '', result.local?.content.text ?? ''),
  ].join('\n')
  await showPaged(context, options, { ...result, ref, diff }, `Git diff: ${post.title} (${options.ref} → local)\n${diff}`, pagerRunner)
}
