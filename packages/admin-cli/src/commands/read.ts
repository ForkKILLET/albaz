import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'

export const printSnapshot = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  context.writeJson(await admin.getSnapshot())
}

export const validateBlog = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const report = await admin.validate()
  context.writeJson(report)
  if (! report.valid) {
    throw new AdminCliError('validation_failed', 'Blog data validation failed', 2)
  }
}

export const listPosts = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const snapshot = await admin.getSnapshot()
  context.writeJson({
    manifestRevision: snapshot.revision,
    posts: snapshot.manifest.posts,
  })
}

export const getPost = async (
  context: CommandContext,
  id: string,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  context.writeJson(await admin.getPost(id))
}
