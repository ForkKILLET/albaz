import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import {
  formatContentStatus,
  formatContentSync,
} from '../format'
import type { PostReference } from '../reference'
import { createAdminCliWorkflow } from '../workflow'

export const showContentStatus = async (
  context: CommandContext,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const status = await createAdminCliWorkflow(admin).getContentStatus()
  context.write(
    status,
    formatContentStatus(status, { color: context.color }),
  )
}

export const syncContent = async (
  context: CommandContext,
  reference?: PostReference,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).syncContent(reference)
  context.write(
    result,
    formatContentSync(result, { color: context.color }),
  )
}
