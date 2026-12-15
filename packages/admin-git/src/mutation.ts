import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { PostNotFoundError, RevisionConflictError, revisionOf } from '@albaz/admin-core'
import type { BlogRepository, CommitChanges, MutationResult } from '@albaz/admin-core'
import { MANIFEST_PATH } from '@albaz/schema'
import type { ManifestPostV1, ManifestV1 } from '@albaz/schema'
import { GitAdapterError } from './errors'
import type { GitAdapter } from './git'
import { assetMessage, blogSettingsMessage, isRepositoryFile } from './blog-files'
import { preparePostCommit } from './manifest'

export class GitCommitError extends GitAdapterError {
  readonly result: MutationResult
  readonly paths: string[]

  constructor(result: MutationResult, paths: string[], cause: unknown) {
    super('git_commit_failed', `Data saved, but Git commit failed: ${cause instanceof Error ? cause.message : String(cause)}. Review the working tree and commit manually.`, { cause })
    this.result = result
    this.paths = paths
  }
}

export type GitCommitMessage = string | ((before: ManifestV1, after: ManifestV1) => string)

export const blogDataCommitMessage = 'albaz: update blog data'

const articleCommitAction = (before?: ManifestPostV1, after?: ManifestPostV1): string => {
  if (before && after) return `update ${before.route.path}${after.route.path !== before.route.path ? ` → ${after.route.path}` : ''}`
  if (after) return `create ${after.route.path}`
  return before ? `remove ${before.route.path}` : 'update blog data'
}

export const suggestCommitMessage = (changes: CommitChanges): string | null => {
  const asset = changes.singleAsset
  if (! changes.manifest && asset) return assetMessage(asset.path, asset.favicon)
  if (changes.blog && ! changes.posts.some(post => post.metadataChanged)
    && (asset?.favicon || (! changes.posts.length && ! changes.otherFiles.length))) return blogSettingsMessage
  if (! changes.blog && ! changes.manifest && ! changes.posts.length && ! changes.otherFiles.some(file => isRepositoryFile(file.path))) return null
  if (changes.blog || changes.posts.length !== 1 || changes.otherFiles.length) {
    const actions = changes.posts.map(post => `- ${articleCommitAction(post.before, post.after)}`)
    if (changes.blog) actions.push('- update blog settings')
    for (const file of changes.otherFiles) actions.push(`- ${file.kind === 'added' ? 'create' : file.kind === 'removed' ? 'remove' : 'update'} ${/[\r\n]/.test(file.path) ? JSON.stringify(file.path) : file.path}`)
    return actions.length ? `${blogDataCommitMessage}\n\n${actions.join('\n')}` : blogDataCommitMessage
  }
  const [post] = changes.posts
  return `albaz: ${articleCommitAction(post.before, post.after)}`
}

export const postUpdateCommitMessage = (selector: { id: string } | { routePath: string }) => (before: ManifestV1, after: ManifestV1): string => {
  const post = before.posts.find(post => 'id' in selector ? post.id === selector.id : post.route.path === selector.routePath)
  if (! post) throw new PostNotFoundError('id' in selector ? selector.id : selector.routePath)
  return `albaz: ${articleCommitAction(post, after.posts.find(entry => entry.id === post.id))}`
}

/** Git wraps persistence rather than individual domain commands. */
export const withGitCommit = (repository: BlogRepository, adapter: GitAdapter, message: GitCommitMessage, sync = false): BlogRepository => ({
  readManifest: () => repository.readManifest(),
  readContent: file => repository.readContent(file),
  readDependencyRevision: file => repository.readDependencyRevision(file),
  validate: () => repository.validate(),
  assertNewContentPath: repository.assertNewContentPath?.bind(repository),
  readImportableFile: repository.readImportableFile?.bind(repository),
  async apply(mutation) {
    const external = sync ? (mutation.contentChecks ?? []).map(check => check.path) : []
    const paths = [...new Set([
      MANIFEST_PATH,
      ...(mutation.content ? [mutation.content.path] : []),
      ...(mutation.contentWrites ?? []).map(write => write.path),
      ...external,
    ])]
    const before = await repository.readManifest()
    if (before.revision !== mutation.expectedManifestRevision) {
      throw new RevisionConflictError('manifest', MANIFEST_PATH, mutation.expectedManifestRevision, before.revision)
    }
    const previous = new Map(before.manifest.posts.map(post => [post.id, post]))
    const modified = mutation.manifest.posts.filter(post => ! isDeepStrictEqual(previous.get(post.id), post))
    const target = modified.length === 1 && ! mutation.contentWrites && (! sync || ! previous.has(modified[0].id))
      && mutation.manifest.posts.length === previous.size + Number(! previous.has(modified[0].id))
      && isDeepStrictEqual(before.manifest.blog, mutation.manifest.blog)
      ? modified[0] : undefined
    const expected = await adapter.prepare(target ? paths.filter(file => file !== MANIFEST_PATH) : paths, external)
    const partial = target && expected.head ? await preparePostCommit(adapter, expected.head, mutation.manifest, target.id) : undefined
    if (target && (! partial || ! isDeepStrictEqual(partial.before, previous.get(target.id)))) {
      throw new GitAdapterError('git_dirty_paths', 'Commit existing changes to this article before saving and committing')
    }
    const summary = typeof message === 'string' ? message : message(before.manifest, mutation.manifest)
    const result = await repository.apply(mutation)
    const changed = [...new Set([...result.changes.map(change => change.path), ...external])]
    try {
      // A different writer may have changed a file after the data lock was released.
      const revisions = new Map<string, string | null>([[MANIFEST_PATH, result.manifestRevision]])
      for (const write of [...(mutation.content ? [mutation.content] : []), ...mutation.contentWrites ?? []]) {
        revisions.set(write.path, write.text === null ? null : revisionOf(write.text))
      }
      if (sync) for (const check of mutation.contentChecks ?? []) revisions.set(check.path, check.expectedRevision)
      const recheck = async () => {
        for (const file of changed) {
          let actual: string | null
          try { actual = revisionOf(await fs.readFile(path.join(adapter.dataRoot, file))) }
          catch (cause) {
            if (typeof cause !== 'object' || cause === null || ! ('code' in cause) || cause.code !== 'ENOENT') throw cause
            actual = null
          }
          if (! revisions.has(file) || revisions.get(file) !== actual) throw new GitAdapterError('git_content_changed', `File changed after saving: ${file}`)
        }
      }
      const gitCommit = partial
        ? await partial.commit({ manifest: mutation.manifest, revision: result.manifestRevision }, expected.branch, changed, summary, recheck)
        : await adapter.commit(changed, summary, expected, recheck)
      return { ...result, gitCommit }
    }
    catch (cause) {
      throw new GitCommitError(result, changed, cause)
    }
  },
})
