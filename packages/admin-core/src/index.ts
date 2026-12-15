export * from './commands'
export * from './adapters'
export * from './errors'
export * from './adapters/filesystem/repository'
export { resolveExistingDataPath } from './adapters/filesystem/paths'
export { withWriteLock } from './adapters/filesystem/lock'
export * from './models'
export * from './move'
export * from './deployment'
export * from './dependencies'
export * from './drafts'
export * from './publish'
export * from './adapters/http'
export * from './repository'
export * from './revision'
export * from './service'
export { compileTypst, compileTypstDraft, previewTypstDraft, scanTypstDependencies, TypstCompileError } from './typst'
export { scanMarkdownDependencies } from './markdown'

import type { AdminService, AdminServiceOptions } from './service'
import { createAdminService } from './service'
import type { OpenFileSystemRepositoryOptions } from './adapters/filesystem/repository'
import { openFileSystemRepository } from './adapters/filesystem/repository'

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
