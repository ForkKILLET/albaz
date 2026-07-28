import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import {
  formatMutation,
  formatRemovedPost,
} from '../format'
import type { PostReference } from '../reference'
import { formatPostReference } from '../reference'
import { createAdminCliWorkflow } from '../workflow'

export const setBlogTitle = async (
  context: CommandContext,
  title: string,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).setBlogTitle(title)
  context.write(
    result,
    formatMutation(`Blog title updated: ${title}`, result, {
      color: context.color,
    }),
  )
}

export const setBlogFooter = async (
  context: CommandContext,
  html: string,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).setBlogFooter(html)
  context.write(
    result,
    formatMutation('Blog footer updated', result, {
      color: context.color,
    }),
  )
}

export const unsetBlogFooter = async (
  context: CommandContext,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).unsetBlogFooter()
  context.write(
    result,
    formatMutation('Blog footer removed', result, {
      color: context.color,
    }),
  )
}

export const removePost = async (
  context: CommandContext,
  reference: PostReference,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).removePost(reference)
  context.write(
    result,
    formatRemovedPost(formatPostReference(reference), result, {
      color: context.color,
    }),
  )
}
