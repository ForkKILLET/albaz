import fs from 'node:fs/promises'
import path from 'node:path'

import { PostNotFoundError, RevisionConflictError, revisionOf } from '@albaz/admin-core'
import type { BlogRepository, CommitChanges, MutationResult } from '@albaz/admin-core'
import { MANIFEST_PATH } from '@albaz/schema'
import type { ManifestPostV1, ManifestV1 } from '@albaz/schema'
import { GitAdapterError } from './errors'
import type { GitAdapter } from './git'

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

const articleCommitMessage = (before?: ManifestPostV1, after?: ManifestPostV1): string => {
  if (before && after) return `albaz: update ${before.route.path}${after.route.path !== before.route.path ? ` → ${after.route.path}` : ''}`
  if (after) return `albaz: create ${after.route.path}`
  return before ? `albaz: remove ${before.route.path}` : blogDataCommitMessage
}

export const suggestCommitMessage = (changes: CommitChanges): string | null => {
  if (! changes.blog && ! changes.manifest && ! changes.posts.length) return null
  if (changes.blog || changes.posts.length !== 1 || changes.otherFiles.length) return blogDataCommitMessage
  const [post] = changes.posts
  return articleCommitMessage(post.before, post.after)
}

export const postUpdateCommitMessage = (selector: { id: string } | { routePath: string }) => (before: ManifestV1, after: ManifestV1): string => {
  const post = before.posts.find(post => 'id' in selector ? post.id === selector.id : post.route.path === selector.routePath)
  if (! post) throw new PostNotFoundError('id' in selector ? selector.id : selector.routePath)
  return articleCommitMessage(post, after.posts.find(entry => entry.id === post.id))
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
    const expected = await adapter.prepare(paths, external)
    let summary = message
    if (typeof summary !== 'string') {
      const before = await repository.readManifest()
      if (before.revision !== mutation.expectedManifestRevision) {
        throw new RevisionConflictError('manifest', MANIFEST_PATH, mutation.expectedManifestRevision, before.revision)
      }
      summary = summary(before.manifest, mutation.manifest)
    }
    const result = await repository.apply(mutation)
    const changed = [...new Set([...result.changes.map(change => change.path), ...external])]
    try {
      // A different writer may have changed a file after the data lock was released.
      const revisions = new Map<string, string | null>([[MANIFEST_PATH, result.manifestRevision]])
      for (const write of [...(mutation.content ? [mutation.content] : []), ...mutation.contentWrites ?? []]) {
        revisions.set(write.path, write.text === null ? null : revisionOf(write.text))
      }
      if (sync) for (const check of mutation.contentChecks ?? []) revisions.set(check.path, check.expectedRevision)
      for (const file of changed) {
        let actual: string | null
        try { actual = revisionOf(await fs.readFile(path.join(adapter.dataRoot, file))) }
        catch (cause) {
          if (typeof cause !== 'object' || cause === null || ! ('code' in cause) || cause.code !== 'ENOENT') throw cause
          actual = null
        }
        if (! revisions.has(file) || revisions.get(file) !== actual) throw new GitAdapterError('git_content_changed', `File changed after saving: ${file}`)
      }
      const gitCommit = await adapter.commit(changed, summary, expected)
      return { ...result, gitCommit }
    }
    catch (cause) {
      throw new GitCommitError(result, changed, cause)
    }
  },
})
