import fs from 'node:fs/promises'
import path from 'node:path'

import { createAdminService, openFileSystemRepository, revisionOf } from '@albaz/admin-core'
import type { MutationResult } from '@albaz/admin-core'
import { MANIFEST_PATH } from '@albaz/schema'

import type { CommandContext } from './context'
import { AdminCliError } from './errors'
import { GitAdapter } from '@albaz/admin-git'

export class GitCommitError extends AdminCliError {
  readonly result: MutationResult
  readonly paths: string[]

  constructor(result: MutationResult, paths: string[], cause: unknown) {
    super('git_commit_failed', `Data saved, but Git commit failed: ${cause instanceof Error ? cause.message : String(cause)}. Review the working tree and commit manually.`, 1, { cause })
    this.result = result
    this.paths = paths
  }
}

/** Git wraps persistence rather than individual domain commands. */
export const openMutationAdmin = async (context: CommandContext, message: string, sync = false) => {
  const repository = await openFileSystemRepository({ dataDir: context.dataDir })
  if (! await context.shouldCommit?.()) return createAdminService({ repository })

  const adapter = await GitAdapter.open(context.dataDir)
  return createAdminService({
    repository: {
      readManifest: () => repository.readManifest(),
      readContent: file => repository.readContent(file),
      validate: () => repository.validate(),
      assertNewContentPath: file => repository.assertNewContentPath(file),
      async apply(mutation) {
        const external = sync ? (mutation.contentChecks ?? []).map(check => check.path) : []
        const paths = [...new Set([
          MANIFEST_PATH,
          ...(mutation.content ? [mutation.content.path] : []),
          ...(mutation.contentWrites ?? []).map(write => write.path),
          ...external,
        ])]
        const expected = await adapter.prepare(paths, external)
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
            if (! revisions.has(file) || revisions.get(file) !== actual) throw new AdminCliError('git_content_changed', `File changed after saving: ${file}`)
          }
          const gitCommit = await adapter.commit(changed, context.commitMessage ?? message, expected)
          return { ...result, gitCommit }
        }
        catch (cause) {
          throw new GitCommitError(result, changed, cause)
        }
      },
    },
  })
}
