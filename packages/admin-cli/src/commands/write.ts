import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import {
  formatMutation,
  formatRemovedPost,
} from '../format'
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

export const removePost = async (
  context: CommandContext,
  selector: string,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).removePost(selector)
  context.write(
    result,
    formatRemovedPost(selector, result, { color: context.color }),
  )
}
