import { AdminCoreError, ManifestValidationError, RevisionConflictError } from '@albaz/admin-core'
import { GitAdapterError, GitCommitError } from '@albaz/admin-git'
import type { AdminApiError } from '@albaz/schema'

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const describeError = (cause: unknown): { status: number, body: AdminApiError } => {
  const error = cause instanceof HttpError ? cause : domainError(cause)
  return {
    status: error.status,
    body: { error: { code: error.code, message: error.message, details: error.details } },
  }
}

const domainError = (cause: unknown): HttpError => {
  if (cause instanceof AdminCoreError) {
    const status = cause.code === 'post_not_found' ? 404
      : ['revision_conflict', 'draft_conflict', 'write_locked', 'content_already_exists'].includes(cause.code) ? 409
        : ['mutation_failed', 'transaction_recovery_failed'].includes(cause.code) ? 500 : 422
    const details = cause instanceof RevisionConflictError ? {
      resource: cause.resource, path: cause.path,
      expectedRevision: cause.expectedRevision, actualRevision: cause.actualRevision,
    } : cause instanceof ManifestValidationError ? { issues: cause.issues } : undefined
    return new HttpError(status, cause.code, cause.message, details)
  }
  if (cause instanceof GitCommitError) {
    return new HttpError(500, cause.code, cause.message, { result: cause.result, paths: cause.paths })
  }
  if (cause instanceof GitAdapterError) return new HttpError(409, cause.code, cause.message)
  return new HttpError(500, 'unexpected_error', 'Unexpected admin server error')
}
