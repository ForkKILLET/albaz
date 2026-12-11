import { PostNotFoundError } from '@albaz/admin-core'
import { GitAdapterError } from '@albaz/admin-git'
import { describe, expect, it } from 'vitest'

import {
  AdminCliError,
  errorDocument,
  formatAdminError,
  PostEditError,
} from '../src/errors'

describe('admin CLI errors', () => {
  it('preserves adapter error codes at the CLI boundary', () => {
    expect(errorDocument(new GitAdapterError('git_failed', 'Git failed'))).toEqual({
      error: { name: 'GitAdapterError', code: 'git_failed', message: 'Git failed' },
    })
  })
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

  it('formats preserved-file validation issues on separate lines', () => {
    const error = new PostEditError(
      'create_save_failed',
      'Cannot create the post: Manifest validation failed',
      '/tmp/albaz-create/post.md',
      {
        issues: [{
          severity: 'error',
          code: 'manifest_invalid',
          path: 'posts.3.route.path',
          message: 'must be a safe relative POSIX path',
        }],
      },
    )

    expect(formatAdminError(error, { color: false })).toBe([
      'Error [create_save_failed]: Cannot create the post: Manifest validation failed',
      '  editedFile: /tmp/albaz-create/post.md',
      '  issues:',
      '    posts.3.route.path: must be a safe relative POSIX path',
    ].join('\n'))
  })
})
