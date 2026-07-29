import type { BlogSnapshot } from '@albaz/admin-core'
import { describe, expect, it } from 'vitest'

import {
  formatPostCreatePreview,
  formatPostList,
  formatValidation,
} from '../src/format'

const NOW = '2026-07-23T00:00:00.000Z'

const post: BlogSnapshot['manifest']['posts'][number] = {
  id: 'notes/hello.md',
  route: { path: 'hello' },
  title: 'Hello',
  summary: '',
  createdAt: NOW,
  updatedAt: NOW,
  tags: ['test'],
  content: {
    path: 'content/hello.md',
    mediaType: 'text/markdown',
  },
}

describe('human-readable admin output', () => {
  it('highlights accepted create values like post metadata', () => {
    const output = formatPostCreatePreview({
      title: 'Preview post',
      summary: 'Ready to edit',
      tags: ['dev', 'notes'],
      routePath: 'dev/preview.md',
      contentPath: 'content/preview.md',
      mediaType: 'text/markdown',
    }, {
      color: true,
    })

    expect(output).toContain('\u001B[1mPreview post\u001B[22m')
    expect(output).toContain('\u001B[34mdev/preview.md\u001B[39m')
    expect(output).toContain('\u001B[35mdev, notes\u001B[39m')
  })

  it('formats dates in the selected locale and time zone', () => {
    const output = formatPostList([post], 'sha256:manifest', {
      color: false,
      locale: 'en-US',
      timeZone: 'UTC',
    })

    expect(output).toContain('Summary: none')
    expect(output).toContain('Updated: Jul 23, 2026, 12:00:00 AM UTC')
    expect(output).toContain('Route: hello')
    expect(output).not.toContain('ID:')
    expect(output).not.toContain(NOW)
  })

  it('adds ANSI color only when enabled', () => {
    const report = { valid: true, issues: [] }
    const plain = formatValidation(report, { color: false })
    const colored = formatValidation(report, { color: true })

    expect(plain).toBe('Valid: yes\nIssues: 0')
    expect(plain).not.toContain('\u001B[')
    expect(colored).toContain('\u001B[')
    expect(colored).toContain('\u001B[32myes\u001B[39m')
  })
})
