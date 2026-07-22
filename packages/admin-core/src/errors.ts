import type { ValidationIssue } from './models'

export type AdminCoreErrorCode =
  | 'data_root_invalid'
  | 'manifest_unreadable'
  | 'manifest_invalid'
  | 'post_not_found'
  | 'content_unreadable'
  | 'path_outside_data_root'

export class AdminCoreError extends Error {
  override name = 'AdminCoreError'
  readonly code: AdminCoreErrorCode

  constructor(
    code: AdminCoreErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.code = code
  }
}

export class DataRootError extends AdminCoreError {
  override name = 'DataRootError'
  readonly dataDir: string

  constructor(dataDir: string, options?: ErrorOptions) {
    super('data_root_invalid', `Invalid data directory: ${dataDir}`, options)
    this.dataDir = dataDir
  }
}

export class ManifestReadError extends AdminCoreError {
  override name = 'ManifestReadError'
  readonly manifestPath: string

  constructor(manifestPath: string, options?: ErrorOptions) {
    super('manifest_unreadable', `Cannot read manifest: ${manifestPath}`, options)
    this.manifestPath = manifestPath
  }
}

export class ManifestValidationError extends AdminCoreError {
  override name = 'ManifestValidationError'
  readonly issues: readonly ValidationIssue[]

  constructor(issues: readonly ValidationIssue[], options?: ErrorOptions) {
    super('manifest_invalid', 'Manifest validation failed', options)
    this.issues = issues
  }
}

export class PostNotFoundError extends AdminCoreError {
  override name = 'PostNotFoundError'
  readonly postId: string

  constructor(postId: string) {
    super('post_not_found', `Post not found: ${postId}`)
    this.postId = postId
  }
}

export type ContentReadFailure = 'missing' | 'not-file' | 'unreadable'

export class ContentReadError extends AdminCoreError {
  override name = 'ContentReadError'
  readonly contentPath: string
  readonly reason: ContentReadFailure

  constructor(
    contentPath: string,
    reason: ContentReadFailure,
    options?: ErrorOptions,
  ) {
    super('content_unreadable', `Cannot read post content: ${contentPath}`, options)
    this.contentPath = contentPath
    this.reason = reason
  }
}

export class PathOutsideDataRootError extends AdminCoreError {
  override name = 'PathOutsideDataRootError'
  readonly relativePath: string
  readonly resolvedPath: string

  constructor(
    relativePath: string,
    resolvedPath: string,
  ) {
    super(
      'path_outside_data_root',
      `Path resolves outside data directory: ${relativePath}`,
    )
    this.relativePath = relativePath
    this.resolvedPath = resolvedPath
  }
}
