import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AdminCliIo } from '../src/context'
import { AdminCliError } from '../src/errors'
import { createAdminCli } from '../src/program'

const NOW = '2026-07-23T00:00:00.000Z'

describe('admin CLI write commands', () => {
  let tempDir: string
  let output: string[]
  let io: AdminCliIo

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-cli-write-'))
    output = []
    io = {
      writeOutput: text => output.push(text),
      writeError: () => {},
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'Before', extension: true },
      posts: [{
        id: 'existing-id',
        route: { path: 'existing' },
        title: 'Existing',
        summary: '',
        createdAt: NOW,
        updatedAt: NOW,
        tags: [],
        content: {
          path: 'content/existing.md',
          mediaType: 'text/markdown',
        },
      }],
      extension: true,
    }, null, 2)}\n`)
    await fs.writeFile(path.join(tempDir, 'content/existing.md'), '# Existing\n')
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const run = async (...args: string[]): Promise<Record<string, unknown>> => {
    output = []
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir',
      tempDir,
      '--json',
      ...args,
    ])
    return JSON.parse(output.join('')) as Record<string, unknown>
  }

  const snapshot = () => run('snapshot')

  it('sets the blog title with an expected manifest revision', async () => {
    const before = await snapshot()
    const result = await run(
      'blog',
      'set-title',
      'After',
      '--manifest-revision',
      String(before.revision),
    )

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    await expect(snapshot()).resolves.toMatchObject({
      manifest: {
        blog: { title: 'After', extension: true },
        extension: true,
      },
    })
  })

  it('describes mutations in human-readable output by default', async () => {
    const before = await snapshot()
    output = []

    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'blog', 'set-title', 'Readable',
      '--manifest-revision', String(before.revision),
    ])

    expect(output.join('')).toMatch(
      /^Blog title updated: Readable\nManifest revision: sha256:[^\n]+\nChanges:\n  - modified: @albaz\/index\.json\n$/,
    )
  })

  it('creates, updates, and removes a post while retaining its content', async () => {
    const createSource = path.join(tempDir, 'new-post.source.md')
    await fs.writeFile(createSource, '# Created\n')
    const beforeCreate = await snapshot()
    const created = await run(
      'post',
      'create',
      '--manifest-revision', String(beforeCreate.revision),
      '--title', 'Created',
      '--summary', 'From CLI',
      '--route-path', 'journal/created',
      '--content-path', 'entries/created.md',
      '--content-file', createSource,
      '--media-type', 'text/markdown',
      '--tag', 'one', 'two',
    )
    const id = String(created.id)
    expect(id).not.toBe('')
    expect(created.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'entries/created.md', kind: 'created' },
    ])

    const createdPost = await run('post', 'get', id)
    expect(createdPost).toMatchObject({
      post: {
        id,
        route: { path: 'journal/created' },
        tags: ['one', 'two'],
        content: { path: 'entries/created.md' },
      },
      content: { text: '# Created\n' },
    })

    const updateSource = path.join(tempDir, 'updated.source.html')
    await fs.writeFile(updateSource, '<h1>Updated</h1>\n')
    const updated = await run(
      'post',
      'update', id,
      '--manifest-revision', String(createdPost.manifestRevision),
      '--content-revision', String(
        (createdPost.content as Record<string, unknown>).revision,
      ),
      '--title', 'Updated',
      '--route-path', 'writing/updated',
      '--content-file', updateSource,
      '--media-type', 'text/html',
      '--clear-tags',
    )
    expect(updated.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'entries/created.md', kind: 'modified' },
    ])

    const updatedPost = await run('post', 'get', id)
    expect(updatedPost).toMatchObject({
      post: {
        title: 'Updated',
        route: { path: 'writing/updated' },
        tags: [],
        content: {
          path: 'entries/created.md',
          mediaType: 'text/html',
        },
      },
      content: { text: '<h1>Updated</h1>\n' },
    })

    const removed = await run(
      'post',
      'remove', id,
      '--manifest-revision', String(updatedPost.manifestRevision),
    )
    expect(removed.retainedContentPath).toBe('entries/created.md')
    await expect(fs.readFile(path.join(tempDir, 'entries/created.md'), 'utf8'))
      .resolves.toBe('<h1>Updated</h1>\n')
    expect(
      ((await snapshot()).manifest as { posts: { id: string }[] }).posts,
    ).not.toContainEqual(expect.objectContaining({ id }))
  })

  it('rejects a content update without a content revision before writing', async () => {
    const source = path.join(tempDir, 'update.md')
    await fs.writeFile(source, '# Update\n')
    const before = await snapshot()
    output = []

    await expect(createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'update', 'existing-id',
      '--manifest-revision', String(before.revision),
      '--content-file', source,
    ])).rejects.toMatchObject({
      name: AdminCliError.name,
      code: 'content_revision_required',
    })
    expect(output).toEqual([])
    expect((await snapshot()).revision).toBe(before.revision)
  })

  it('rejects an update with no patch fields', async () => {
    const before = await snapshot()
    output = []

    await expect(createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'update', 'existing-id',
      '--manifest-revision', String(before.revision),
    ])).rejects.toMatchObject({
      name: AdminCliError.name,
      code: 'empty_patch',
    })
    expect(output).toEqual([])
  })
})
