import { PostNotFoundError } from '@albaz/admin-core'
import { describe, expect, it } from 'vitest'

import {
  AdminCliError,
  errorDocument,
  formatAdminError,
} from '../src/errors'

describe('admin CLI errors', () => {
  it('formats core errors for people without exposing process-only fields', () => {
    const error = new PostNotFoundError('missing-id')

    expect(formatAdminError(error, { color: false })).toBe([
      'Error [post_not_found]: Post not found: missing-id',
      '  postId: missing-id',
    ].join('\n'))
  })

  it('colors human-readable errors when enabled', () => {
    const output = formatAdminError(
      new PostNotFoundError('missing-id'),
      { color: true },
    )

    expect(output).toContain('\u001B[31m')
    expect(output).toContain('Post not found: missing-id')
  })

  it('keeps structured errors available for JSON output', () => {
    const error = new AdminCliError('validation_failed', 'Invalid blog', 2)

    expect(errorDocument(error)).toEqual({
      error: {
        name: 'AdminCliError',
        code: 'validation_failed',
        message: 'Invalid blog',
      },
    })
  })
})
