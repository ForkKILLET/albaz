import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import {
  formatBlogOverview,
  formatPost,
  formatPostList,
  formatSnapshot,
  formatValidation,
} from '../format'
import type { BlogOverview } from '../format'
import { createAdminCliWorkflow } from '../workflow'

export const printSnapshot = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const snapshot = await admin.getSnapshot()
  context.write(snapshot, formatSnapshot(snapshot, { color: context.color }))
}

export const validateBlog = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const report = await admin.validate()
  context.write(report, formatValidation(report, { color: context.color }))
  if (! report.valid) {
    throw new AdminCliError('validation_failed', 'Blog data validation failed', 2)
  }
}

export const showBlogOverview = async (
  context: CommandContext,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const snapshot = await admin.getSnapshot()
  const lastUpdatedAt = snapshot.manifest.posts.reduce<string | null>(
    (latest, post) => (
      latest === null || Date.parse(post.updatedAt) > Date.parse(latest)
        ? post.updatedAt
        : latest
    ),
    null,
  )
  const overview: BlogOverview = {
    blog: snapshot.manifest.blog,
    posts: {
      count: snapshot.manifest.posts.length,
      lastUpdatedAt,
    },
    manifestRevision: snapshot.revision,
  }
  context.write(
    overview,
    formatBlogOverview(overview, { color: context.color }),
  )
}

export const listPosts = async (context: CommandContext): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const snapshot = await admin.getSnapshot()
  const result = {
    manifestRevision: snapshot.revision,
    posts: snapshot.manifest.posts,
  }
  context.write(
    result,
    formatPostList(snapshot.manifest.posts, snapshot.revision, {
      color: context.color,
    }),
  )
}

export const getPost = async (
  context: CommandContext,
  selector: string,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const post = await createAdminCliWorkflow(admin).getPost(selector)
  context.write(post, formatPost(post, { color: context.color }))
}
