import type { ValidationIssue } from './models'

export type AdminCoreErrorCode =
  | 'data_root_invalid'
  | 'manifest_unreadable'
  | 'manifest_invalid'
  | 'post_not_found'
  | 'content_unreadable'
  | 'path_outside_data_root'
  | 'revision_conflict'
  | 'draft_conflict'
  | 'content_already_exists'
  | 'invalid_command'
  | 'mutation_failed'
  | 'write_locked'
  | 'transaction_recovery_failed'
  | 'publish_validation_failed'
  | 'publish_content_dirty'
  | 'publish_dependency_unavailable'
  | 'publish_dependency_uncommitted'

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

export type RevisionResource = 'manifest' | 'content'

export class RevisionConflictError extends AdminCoreError {
  override name = 'RevisionConflictError'
  readonly resource: RevisionResource
  readonly path: string
  readonly expectedRevision: string | null
  readonly actualRevision: string | null

  constructor(
    resource: RevisionResource,
    path: string,
    expectedRevision: string | null,
    actualRevision: string | null,
  ) {
    super(
      'revision_conflict',
      `${resource === 'manifest' ? 'Manifest' : 'Content'} revision conflict: ${path}`,
    )
    this.resource = resource
    this.path = path
    this.expectedRevision = expectedRevision
    this.actualRevision = actualRevision
  }
}

export class ContentAlreadyExistsError extends AdminCoreError {
  override name = 'ContentAlreadyExistsError'
  readonly contentPath: string

  constructor(contentPath: string) {
    super('content_already_exists', `Post content already exists: ${contentPath}`)
    this.contentPath = contentPath
  }
}

export class InvalidCommandError extends AdminCoreError {
  override name = 'InvalidCommandError'

  constructor(message: string) {
    super('invalid_command', message)
  }
}

export class MutationFailedError extends AdminCoreError {
  override name = 'MutationFailedError'

  constructor(message: string, options?: ErrorOptions) {
    super('mutation_failed', message, options)
  }
}

export class WriteLockedError extends AdminCoreError {
  override name = 'WriteLockedError'
  readonly lockPath: string

  constructor(lockPath: string, options?: ErrorOptions) {
    super('write_locked', `Another admin operation holds the write lock: ${lockPath}`, options)
    this.lockPath = lockPath
  }
}

export class TransactionRecoveryError extends AdminCoreError {
  override name = 'TransactionRecoveryError'
  readonly transactionId: string

  constructor(transactionId: string, message: string, options?: ErrorOptions) {
    super(
      'transaction_recovery_failed',
      `Cannot recover transaction ${transactionId}: ${message}`,
      options,
    )
    this.transactionId = transactionId
  }
}
