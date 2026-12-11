export * from './commands'
export * from './errors'
export * from './filesystem/repository'
export * from './models'
export * from './move'
export * from './deployment'
export * from './repository'
export * from './revision'
export * from './service'

import type { AdminService, AdminServiceOptions } from './service'
import { createAdminService } from './service'
import type { OpenFileSystemRepositoryOptions } from './filesystem/repository'
import { openFileSystemRepository } from './filesystem/repository'

export interface OpenFileSystemAdminOptions extends OpenFileSystemRepositoryOptions {
  now?: AdminServiceOptions['now']
  generateId?: AdminServiceOptions['generateId']
}

export const openFileSystemAdmin = async (
  options: OpenFileSystemAdminOptions,
): Promise<AdminService> => createAdminService({
  repository: await openFileSystemRepository(options),
  now: options.now,
  generateId: options.generateId,
})
