import { AdminCoreError } from '@albaz/admin-core'
import type { ValidationIssue } from '@albaz/admin-core'
import type { CommanderError } from 'commander'
import pc from 'picocolors'

export class AdminCliError extends Error {
  override name = 'AdminCliError'
  readonly code: string
  readonly exitCode: number

  constructor(
    code: string,
    message: string,
    exitCode = 1,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.code = code
    this.exitCode = exitCode
  }
}

export class PostEditError extends AdminCliError {
  override name = 'PostEditError'
  readonly editedFile: string
  readonly issues?: readonly ValidationIssue[]

  constructor(
    code: string,
    message: string,
    editedFile: string,
    options?: ErrorOptions & {
      issues?: readonly ValidationIssue[]
    },
  ) {
    super(code, message, 1, options)
    this.editedFile = editedFile
    if (options?.issues) this.issues = options.issues
  }
}

export class AmbiguousPostSelectorError extends AdminCliError {
  override name = 'AmbiguousPostSelectorError'
  readonly selector: string
  readonly matches: readonly {
    id: string
    routePath: string
  }[]

  constructor(
    selector: string,
    matches: readonly { id: string, routePath: string }[],
  ) {
    super(
      'post_selector_ambiguous',
      `Post selector matches different IDs and route paths: ${selector}`,
    )
    this.selector = selector
    this.matches = matches
  }
}

export interface ErrorDocument {
  error: {
    name: string
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

const detailsOf = (error: Error): Record<string, unknown> | undefined => {
  const details = Object.fromEntries(
    Object.entries(error).filter(([key]) =>
      ! ['name', 'code', 'exitCode'].includes(key)),
  )
  return Object.keys(details).length ? details : undefined
}

export const errorDocument = (error: unknown): ErrorDocument => {
  if (error instanceof AdminCoreError || error instanceof AdminCliError) {
    return {
      error: {
        name: error.name,
        code: error.code,
        message: error.message,
        details: detailsOf(error),
      },
    }
  }
  return {
    error: {
      name: error instanceof Error ? error.name : 'Error',
      code: 'unexpected_error',
      message: error instanceof Error ? error.message : String(error),
    },
  }
}

export const isAdminError = (error: unknown): boolean =>
  error instanceof AdminCoreError || error instanceof AdminCliError

export const formatAdminError = (
  error: unknown,
  { color }: { color?: boolean } = {},
): string => {
  const { error: document } = errorDocument(error)
  const colors = color === undefined ? pc : pc.createColors(color)
  return [
    `${colors.red(colors.bold('Error'))} ${colors.dim(`[${document.code}]`)}: ${document.message}`,
    ...Object.entries(document.details ?? {}).flatMap(([key, value]) => {
      if (key === 'issues' && Array.isArray(value)) {
        return [
          `  ${colors.dim('issues:')}`,
          ...value.map((issue: unknown) => {
            if (
              typeof issue === 'object'
              && issue !== null
              && 'message' in issue
            ) {
              const path = 'path' in issue && typeof issue.path === 'string'
                ? `${issue.path}: `
                : ''
              return `    ${path}${String(issue.message)}`
            }
            return `    ${JSON.stringify(issue)}`
          }),
        ]
      }
      return `  ${colors.dim(`${key}:`)} ${typeof value === 'string' ? value : JSON.stringify(value)}`
    }),
  ].join('\n')
}

export const exitCodeFor = (error: unknown): number => {
  if (error instanceof AdminCliError) return error.exitCode
  if (
    error instanceof Error
    && 'exitCode' in error
    && typeof (error as CommanderError).exitCode === 'number'
  ) return (error as CommanderError).exitCode
  return 1
}
