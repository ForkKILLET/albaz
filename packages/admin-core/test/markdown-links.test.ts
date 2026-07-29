import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { openFileSystemAdmin } from '../src/index'

const NOW = '2026-07-30T00:00:00.000Z'

const post = (
  id: string,
  routePath: string,
  contentPath: string,
) => ({
  id,
  route: { path: routePath },
  title: id,
  summary: '',
  createdAt: NOW,
  updatedAt: NOW,
  tags: [],
  content: {
    path: contentPath,
    mediaType: 'text/markdown',
  },
})

describe('Markdown link validation', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-markdown-links-'))
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'posts/2026'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'posts/guides'), { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const writeBlog = async (source: string) => {
    await fs.writeFile(
      path.join(tempDir, '@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Links' },
        posts: [
          post('current', 'notes/current', 'posts/2026/current.md'),
          post('target', 'projects/albaz', 'posts/guides/albaz.md'),
        ],
      }, null, 2)}\n`,
    )
    await fs.writeFile(path.join(tempDir, 'posts/2026/current.md'), source)
    await fs.writeFile(path.join(tempDir, 'posts/guides/albaz.md'), '# Albaz\n')
  }

  it('accepts inline and reference links matching another content.path', async () => {
    await writeBlog([
      '[Inline](../guides/albaz.md#install)',
      '[Reference][albaz]',
      '',
      '[albaz]: ../guides/albaz.md',
      '',
      '[Attachment](./manual.pdf)',
      '![Image](./missing.md)',
    ].join('\n'))

    const report = await (await openFileSystemAdmin({ dataDir: tempDir })).validate()

    expect(report.issues.filter(issue => issue.code.startsWith('content_')
      && issue.code.includes('link'))).toEqual([])
  })

  it('warns about missing post-like targets and invalid relative paths', async () => {
    await writeBlog([
      '[Missing](../guides/missing.md)',
      '[Outside](../../../outside.md)',
    ].join('\n'))

    const report = await (await openFileSystemAdmin({ dataDir: tempDir })).validate()

    expect(report.valid).toBe(true)
    expect(report.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        severity: 'warning',
        code: 'content_post_link_missing',
        postId: 'current',
        message: expect.stringContaining('line 1'),
      }),
      expect.objectContaining({
        severity: 'warning',
        code: 'content_link_invalid',
        postId: 'current',
        message: expect.stringContaining('line 2'),
      }),
    ]))
  })
})
