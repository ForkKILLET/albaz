import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { revisionOf, type BlogSnapshot, type VersionCommitResult } from '@albaz/admin-core'
import { BlogFavicon, MANIFEST_PATH, type BlogCommitPlan, type CommitVersions, type FileStaging } from '@albaz/schema'
import { git, type GitAdapter } from './git'
import { GitAdapterError } from './errors'
import { commitPartial, indexEntry, selectVersions, type PartialFile } from './partial'
import { manifestVersions } from './manifest'
import { blogSettingsMessage, faviconMessage, localFavicon } from './blog-files'

const stale = () => new GitAdapterError('git_commit_plan_stale', 'The branch, settings or favicon changed. Review them before committing.')
const stagingOf = (previous: unknown, staged: unknown, current: unknown): FileStaging | undefined =>
  isDeepStrictEqual(previous, staged) ? undefined : { state: isDeepStrictEqual(current, staged) ? 'staged' : 'partial' }

const iconChange = async (adapter: GitAdapter, file: string, head: string) => {
  if (! /\.(?:png|jpe?g|gif|webp|avif|svg|ico)$/i.test(file)) {
    throw new GitAdapterError('git_favicon_unsupported', 'Choose a supported image file for the favicon')
  }
  await adapter.assertFilePath(file)
  const target = path.join(adapter.dataRoot, file)
  const stat = await fs.lstat(target).catch(() => undefined)
  if (! stat?.isFile()) throw new GitAdapterError('git_favicon_missing', `Cannot read favicon: ${file}`)
  if (stat.size > 20 * 1024 * 1024) throw new GitAdapterError('git_favicon_unsupported', 'Favicon exceeds 20 MiB')
  const [previous, staged, bytes] = await Promise.all([
    indexEntry(adapter, file, head), indexEntry(adapter, file), fs.readFile(target),
  ])
  const hash = (await git(adapter.root, ['hash-object', '--path', adapter.repoPath(file), '--stdin'], undefined, bytes)).toString().trim()
  const mode = stat.mode & 0o100 ? '100755' : '100644'
  const current = { mode, hash }
  const staging = stagingOf(previous, staged, current)
  return { changed: !! staging || ! isDeepStrictEqual(previous, current), staged, current, staging }
}

export const prepareBlogCommit = async (adapter: GitAdapter, snapshot: BlogSnapshot, favicon = snapshot.manifest.blog.favicon ?? '') => {
  const { branch, head } = await adapter.status()
  if (! head) throw new GitAdapterError('git_manifest_invalid', 'Commit the initial manifest first')
  const { before, index, staged, project } = await manifestVersions(adapter, head)
  const file = favicon ? localFavicon(BlogFavicon.parse(favicon)) : undefined
  if (file && [snapshot.manifest, before, index].some(value => value.posts.some(post => post.content.path === file))) {
    throw new GitAdapterError('git_favicon_unsupported', 'Article content cannot be committed as an icon')
  }
  const icon = file ? await iconChange(adapter, file, head) : undefined
  const revision = revisionOf(JSON.stringify([branch, head, staged, snapshot.manifest.blog, file, icon?.current, icon?.staged]))
  const settingsStaging = stagingOf(before.blog, index.blog, snapshot.manifest.blog)
  const plan: BlogCommitPlan = {
    revision, branch,
    settingsChanged: !! settingsStaging || ! isDeepStrictEqual(before.blog, snapshot.manifest.blog),
    faviconChanged: !! icon?.changed,
    settingsStaging, faviconStaging: icon?.staging,
  }

  const choices = (versions?: CommitVersions, iconOnly = false, editing = false) => selectVersions([
    ...(! iconOnly ? [{ path: MANIFEST_PATH, staging: editing && settingsStaging ? { state: 'partial' as const } : settingsStaging }] : []),
    ...(file ? [{ path: file, staging: icon?.staging }] : []),
  ], versions)
  const commitFiles = async (message: string, files: PartialFile[], selected: Set<string>, saved?: BlogSnapshot): Promise<VersionCommitResult> => {
    const icons = file && icon?.changed ? [file] : []
    if (file && icon?.staging?.state === 'staged') selected.add(file)
    const paths = [...files.map(entry => entry.path), ...icons]
    if (! paths.length) return { state: 'unchanged', message, paths }
    const hash = await commitPartial(adapter, { head, branch }, message, files, async () => {
      if (saved && revisionOf(await fs.readFile(path.join(adapter.dataRoot, MANIFEST_PATH))) !== saved.revision) throw stale()
      if ((await prepareBlogCommit(adapter, snapshot, favicon)).plan.revision !== revision) throw stale()
    }, icons, selected)
    return { state: 'committed', hash, message, paths }
  }
  const commit = async (saved: BlogSnapshot, message?: string, versions?: CommitVersions): Promise<VersionCommitResult> => {
    if (localFavicon(saved.manifest.blog.favicon) !== file) throw stale()
    const selected = choices(versions, false, ! isDeepStrictEqual(saved.manifest.blog, snapshot.manifest.blog))
    const blog = selected.has(MANIFEST_PATH) ? index.blog : saved.manifest.blog
    const files: PartialFile[] = []
    if (! isDeepStrictEqual(before.blog, blog)) {
      files.push(await project(saved, value => ({ ...value, blog })))
    }
    else if (settingsStaging) throw new GitAdapterError('git_no_changes', 'The selected settings match HEAD')
    return commitFiles(message ?? (files.length ? blogSettingsMessage : faviconMessage), files, selected, saved)
  }
  return { plan, commit, choices, commitFavicon: (message = faviconMessage, versions?: CommitVersions) =>
    commitFiles(message, [], choices(versions, true)) }
}
