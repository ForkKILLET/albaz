import { createAdminService, openFileSystemRepository } from '@albaz/admin-core'
import { GitAdapter, withGitCommit } from '@albaz/admin-git'
import type { GitCommitMessage } from '@albaz/admin-git'
import type { CommandContext } from './context'

export { GitCommitError } from '@albaz/admin-git'

export const openMutationAdmin = async (context: CommandContext, message: GitCommitMessage, sync = false) => {
  const repository = await openFileSystemRepository({ dataDir: context.dataDir })
  if (! await context.shouldCommit?.()) return createAdminService({ repository })

  const adapter = await GitAdapter.open(context.dataDir)
  return createAdminService({
    repository: withGitCommit(repository, adapter, context.commitMessage ?? message, sync),
  })
}
