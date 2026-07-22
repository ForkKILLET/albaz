export * from './errors'
export * from './filesystem/repository'
export * from './models'
export * from './repository'
export * from './service'

import type { AdminService } from './service'
import { createAdminService } from './service'
import type { OpenFileSystemRepositoryOptions } from './filesystem/repository'
import { openFileSystemRepository } from './filesystem/repository'

export const openFileSystemAdmin = async (
  options: OpenFileSystemRepositoryOptions,
): Promise<AdminService> => createAdminService({
  repository: await openFileSystemRepository(options),
})
