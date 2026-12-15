import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { revisionOf, serializeManifest, type BlogSnapshot } from '@albaz/admin-core'
import { MANIFEST_PATH, ManifestV1 } from '@albaz/schema'
import { GitAdapterError } from './errors'
import { git, type GitAdapter } from './git'
import { commitPartial, indexEntry, type PartialFile } from './partial'

const readManifest = async (adapter: GitAdapter, hash: string) => {
  const bytes = await git(adapter.root, ['cat-file', 'blob', hash])
  try { return ManifestV1.parse(JSON.parse(bytes.toString())) }
  catch { throw new GitAdapterError('git_manifest_invalid', 'Expected a valid manifest in HEAD and the Git staging area') }
}

export const manifestVersions = async (adapter: GitAdapter, head: string) => {
  await adapter.assertFilePath(MANIFEST_PATH)
  const [base, staged] = await Promise.all([indexEntry(adapter, MANIFEST_PATH, head), indexEntry(adapter, MANIFEST_PATH)])
  if (! base || ! staged) throw new GitAdapterError('git_manifest_invalid', 'The manifest must be tracked in HEAD and the Git staging area')
  const before = await readManifest(adapter, base.hash)
  const index = base.hash === staged.hash ? before : await readManifest(adapter, staged.hash)

  const project = async (saved: BlogSnapshot, replace: (manifest: ManifestV1) => ManifestV1): Promise<PartialFile> => {
    const committed = replace(before)
    const nextIndex = replace(index)
    const exact = isDeepStrictEqual(committed, saved.manifest)
    const bytes = exact ? await fs.readFile(path.join(adapter.dataRoot, MANIFEST_PATH)) : serializeManifest(committed)
    if (exact && revisionOf(bytes) !== saved.revision) throw new GitAdapterError('git_commit_plan_stale', 'Manifest changed after review')
    return {
      path: MANIFEST_PATH, mode: base.mode, stagedMode: staged.mode, commit: bytes,
      staged: isDeepStrictEqual(nextIndex, committed) ? bytes : serializeManifest(nextIndex),
    }
  }
  return { before, index, staged, project }
}

export const preparePostCommit = async (adapter: GitAdapter, head: string, manifest: ManifestV1, id: string, review = false) => {
  const versions = await manifestVersions(adapter, head)
  const find = (value: ManifestV1) => value.posts.find(post => post.id === id)
  const before = find(versions.before)
  const staged = find(versions.index)
  const post = find(manifest)
  const stagedChange = ! isDeepStrictEqual(staged, before)
  const partial = stagedChange && ! isDeepStrictEqual(staged, post)
  if (! post || (partial && (! review || ! staged))) {
    throw new GitAdapterError('git_post_staged', 'Review the separately staged article before committing')
  }
  // Insert new articles relative to the next saved sibling, even when they
  // are committed in reverse order. Never reorder other entries.
  const following = new Set(manifest.posts.slice(manifest.posts.indexOf(post) + 1).map(entry => entry.id))
  const replace = (value: ManifestV1, selected = post) => {
    const posts = [...value.posts]
    const existing = posts.findIndex(entry => entry.id === id)
    const next = posts.findIndex(entry => following.has(entry.id))
    if (existing >= 0) posts[existing] = selected
    else posts.splice(next < 0 ? posts.length : next, 0, selected)
    const result = ManifestV1.safeParse({ ...value, posts })
    if (! result.success) throw new GitAdapterError('git_post_conflict', 'The article route or content path conflicts with another article in Git')
    return result.data
  }
  replace(versions.before)
  replace(versions.index)
  return {
    before, staged: versions.staged,
    staging: stagedChange ? { state: partial ? 'partial' as const : 'staged' as const } : undefined,
    async commit(saved: BlogSnapshot, branch: string | null, paths: string[], message: string, recheck: () => Promise<void>, selected?: ReadonlySet<string>) {
      const file = await versions.project(saved, value => replace(value, selected?.has(MANIFEST_PATH) ? staged : post))
      const hash = await commitPartial(adapter, { head, branch }, message, [file], async () => {
        const current = await indexEntry(adapter, MANIFEST_PATH)
        if (! isDeepStrictEqual(current, versions.staged)) throw new GitAdapterError('git_index_changed', 'Staged manifest changed')
        await recheck()
      }, paths.filter(path => path !== MANIFEST_PATH), selected)
      return { state: 'committed' as const, hash, message, paths }
    },
  }
}
