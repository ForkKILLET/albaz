import { openFileSystemAdmin } from '@albaz/admin-core'

import { loadUserConfig } from '../config'
import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import {
  formatBlogOverview,
  formatPost,
  formatPostList,
  formatValidation,
} from '../format'
import type { BlogOverview } from '../format'
import type { PagerRunner } from '../pager'
import { resolvePager, runPager } from '../pager'
import { parsePostListFields } from '../post-fields'
import type { PostReference } from '../reference'
import { createAdminCliWorkflow } from '../workflow'

export interface GetPostOptions {
  pager?: string | boolean
}

export interface ListPostsOptions {
  fields?: string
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

export const listPosts = async (
  context: CommandContext,
  options: ListPostsOptions,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const snapshot = await admin.getSnapshot()
  const fields = parsePostListFields(options.fields)
  const result = {
    count: snapshot.manifest.posts.length,
    manifestRevision: snapshot.revision,
    posts: fields
      ? snapshot.manifest.posts.map(post => Object.fromEntries(
          fields.map(field => [field, post[field]]),
        ))
      : snapshot.manifest.posts,
  }
  context.write(
    result,
    formatPostList(snapshot.manifest.posts, snapshot.revision, {
      color: context.color,
      fields,
    }),
  )
}

export const getPost = async (
  context: CommandContext,
  reference: PostReference,
  options: GetPostOptions,
  pagerRunner: PagerRunner = runPager,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const post = await createAdminCliWorkflow(admin).getPost(reference)
  const humanReadable = formatPost(post, { color: context.color })
  if (context.json) {
    context.write(post, humanReadable)
    return
  }

  const forcePager = typeof options.pager === 'string'
  if (options.pager !== false && (context.isTTY || forcePager)) {
    const userConfig = await loadUserConfig()
    const pager = resolvePager(options.pager, userConfig.pager)
    if (! pager) {
      context.write(post, humanReadable)
      return
    }
    try {
      await pagerRunner(
        pager,
        humanReadable.endsWith('\n')
          ? humanReadable
          : `${humanReadable}\n`,
      )
      return
    }
    catch {
      // Reading succeeded, so fall back to direct output.
    }
  }
  context.write(post, humanReadable)
}
