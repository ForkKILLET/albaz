import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { revisionOf, serializeManifest, type BlogSnapshot, type VersionCommitResult } from '@albaz/admin-core'
import { BlogFavicon, MANIFEST_PATH, ManifestV1 } from '@albaz/schema'
import { git, type GitAdapter } from './git'
import { GitAdapterError } from './errors'
import { commitPartial, indexEntry, type PartialFile } from './partial'

export const blogSettingsMessage = 'albaz: update blog settings'
export const localFavicon = (value?: string) => value && ! /^(?:https?:\/\/|\/)/i.test(value) ? value : undefined
const stale = () => new GitAdapterError('git_commit_plan_stale', 'The branch, settings or favicon changed. Review them before committing.')

const readIndexManifest = async (adapter: GitAdapter, hash: string) => {
  const bytes = await git(adapter.root, ['cat-file', 'blob', hash])
  try { return ManifestV1.parse(JSON.parse(bytes.toString())) }
  catch { throw new GitAdapterError('git_manifest_invalid', 'Expected a valid manifest in HEAD and the Git staging area') }
}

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
  await adapter.assertFilePath(MANIFEST_PATH)
  const [base, staged] = await Promise.all([indexEntry(adapter, MANIFEST_PATH, head), indexEntry(adapter, MANIFEST_PATH)])
  if (! base || ! staged) throw new GitAdapterError('git_manifest_invalid', 'The manifest must be tracked in HEAD and the Git staging area')
  const before = await readIndexManifest(adapter, base.hash)
  const index = base.hash === staged.hash ? before : await readIndexManifest(adapter, staged.hash)
  const file = favicon ? localFavicon(BlogFavicon.parse(favicon)) : undefined
  const icon = file ? await iconChange(adapter, file, head) : undefined
  const revision = revisionOf(JSON.stringify([branch, head, staged, file, icon?.current, icon?.staged]))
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
  const commit = async (saved: BlogSnapshot, message: string): Promise<VersionCommitResult> => {
    const { blog } = saved.manifest
    if (localFavicon(blog.favicon) !== file) throw stale()
    const files: PartialFile[] = []
    if (! isDeepStrictEqual(before.blog, blog)) {
      if (! isDeepStrictEqual(index.blog, before.blog) && ! isDeepStrictEqual(index.blog, blog)) {
        throw new GitAdapterError('git_blog_staged', 'Review the separately staged blog settings before committing')
      }
      const committed = { ...before, blog }
      // A separately saved manifest need not use the repository's pretty printing.
      const bytes = isDeepStrictEqual(committed, saved.manifest)
        ? await fs.readFile(path.join(adapter.dataRoot, MANIFEST_PATH))
        : serializeManifest(committed)
      if (isDeepStrictEqual(committed, saved.manifest) && revisionOf(bytes) !== saved.revision) throw stale()
      files.push({
        path: MANIFEST_PATH, mode: base.mode, stagedMode: staged.mode,
        commit: bytes,
        staged: isDeepStrictEqual({ ...index, blog }, committed) ? bytes : serializeManifest({ ...index, blog }),
      })
    }
    return commitFiles(message, files, saved)
  }
  return { plan, commit, commitFavicon: (message: string) => commitFiles(message, []) }
}
