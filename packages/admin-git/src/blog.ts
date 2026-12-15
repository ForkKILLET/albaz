import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { revisionOf, type BlogSnapshot, type VersionCommitResult } from '@albaz/admin-core'
import { BlogFavicon, MANIFEST_PATH } from '@albaz/schema'
import { git, type GitAdapter } from './git'
import { GitAdapterError } from './errors'
import { commitPartial, indexEntry, type PartialFile } from './partial'
import { manifestVersions } from './manifest'
import { blogSettingsMessage, faviconMessage, localFavicon } from './blog-files'

const stale = () => new GitAdapterError('git_commit_plan_stale', 'The branch, settings or favicon changed. Review them before committing.')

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
  if (! isDeepStrictEqual(previous, staged) && ! isDeepStrictEqual(current, staged)) {
    throw new GitAdapterError('git_favicon_staged', `Review staged changes to ${file} before committing`)
  }
  return { changed: ! isDeepStrictEqual(previous, current), staged, current, bytes }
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
  const plan = {
    revision, branch,
    settingsChanged: ! isDeepStrictEqual(before.blog, snapshot.manifest.blog),
    faviconChanged: !! icon?.changed,
  }

  const commitFiles = async (message: string, files: PartialFile[], saved?: BlogSnapshot): Promise<VersionCommitResult> => {
    if (file && icon?.changed) files.push({ path: file, mode: icon.current.mode, commit: icon.bytes })
    const paths = files.map(entry => entry.path)
    if (! paths.length) return { state: 'unchanged', message, paths }
    const hash = await commitPartial(adapter, { head, branch }, message, files, async () => {
      if (saved && revisionOf(await fs.readFile(path.join(adapter.dataRoot, MANIFEST_PATH))) !== saved.revision) throw stale()
      if ((await prepareBlogCommit(adapter, snapshot, favicon)).plan.revision !== revision) throw stale()
    })
    return { state: 'committed', hash, message, paths }
  }
  const commit = async (saved: BlogSnapshot, message?: string): Promise<VersionCommitResult> => {
    const { blog } = saved.manifest
    if (localFavicon(blog.favicon) !== file) throw stale()
    const files: PartialFile[] = []
    if (! isDeepStrictEqual(before.blog, blog)) {
      if (! isDeepStrictEqual(index.blog, before.blog) && ! isDeepStrictEqual(index.blog, blog)) {
        throw new GitAdapterError('git_blog_staged', 'Review the separately staged blog settings before committing')
      }
      files.push(await project(saved, value => ({ ...value, blog })))
    }
    return commitFiles(message ?? (files.length ? blogSettingsMessage : faviconMessage), files, saved)
  }
  return { plan, commit, commitFavicon: (message = faviconMessage) => commitFiles(message, []) }
}
