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

  const blog = () => run('blog')
  const posts = () => run('post')

  it('previews and moves a content file using route or explicit ID', async () => {
    await run('sync')
    const preview = await run('post', 'move', 'existing', '--to', 'new/file.md', '--dry-run')
    expect(preview).toMatchObject({ dryRun: true, plan: { sourcePath: 'content/existing.md', destinationPath: 'new/file.md' } })
    await expect(fs.access(path.join(tempDir, 'new/file.md'))).rejects.toThrow()
    const result = await run('post', 'move', '--id', 'existing-id', '--to', 'new/file.md')
    expect(result).toMatchObject({ dryRun: false, moves: [{ from: 'content/existing.md', to: 'new/file.md' }] })
    await expect(fs.readFile(path.join(tempDir, 'new/file.md'), 'utf8')).resolves.toBe('# Existing\n')
    await expect(fs.access(path.join(tempDir, 'content/existing.md'))).rejects.toThrow()
  })

  it('sets the blog title without exposing the manifest revision', async () => {
    const result = await run(
      'blog',
      'set',
      'title',
      'After',
    )

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    await expect(blog()).resolves.toMatchObject({
      blog: { title: 'After', extension: true },
    })
  })

  it('sets and removes the favicon without changing other blog metadata', async () => {
    await run('blog', 'set', 'favicon', 'icons/my icon.svg')
    await run('blog', 'set', 'title', 'After')
    await expect(blog()).resolves.toMatchObject({ blog: { title: 'After', favicon: 'icons/my icon.svg', extension: true } })
    await run('blog', 'unset', 'favicon')
    expect((await blog()).blog).toEqual({ title: 'After', extension: true })
  })

  it('sets and removes trusted HTML footer metadata', async () => {
    const html = '<p>© Example · <a href="/legal">Legal</a></p>'
    const added = await run('blog', 'set', 'footer', html)

    expect(added.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    await expect(blog()).resolves.toMatchObject({
      blog: {
        title: 'Before',
        footer: { html },
        extension: true,
      },
    })

    const removed = await run('blog', 'unset', 'footer')
    expect(removed.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    const overview = await blog()
    expect(overview.blog).not.toHaveProperty('footer')
  })

  it('describes mutations in human-readable output by default', async () => {
    output = []

    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'blog', 'set', 'title', 'Readable',
    ])

    expect(output.join('')).toMatch(
      /^Blog title updated: Readable\nManifest revision: sha256:[^\n]+\nChanges:\n  - modified: @albaz\/index\.json\n$/,
    )
  })

  it('organizes blog mutations by action and metadata field', () => {
    const blog = createAdminCli().commands.find(command => command.name() === 'blog')
    const commandNames = blog?.commands.map(command => command.name())
    const set = blog?.commands.find(command => command.name() === 'set')
    const unset = blog?.commands.find(command => command.name() === 'unset')

    expect(commandNames).toContain('set')
    expect(commandNames).toContain('unset')
    expect(commandNames).not.toContain('set-title')
    expect(set?.commands.map(command => command.name()))
      .toEqual(expect.arrayContaining(['title', 'footer']))
    expect(unset?.commands.map(command => command.name())).toContain('footer')
  })

  it('creates, updates, and removes a post while retaining its content', async () => {
    const createSource = path.join(tempDir, 'new-post.source.md')
    await fs.writeFile(createSource, '# Created\n')
    const created = await run(
      'post',
      'create',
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

    const createdPost = await run('post', 'get', 'journal/created')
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
      'update', 'journal/created',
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

    const updatedPost = await run('post', 'get', 'writing/updated')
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
      'remove', 'writing/updated',
    )
    expect(removed.retainedContentPath).toBe('entries/created.md')
    await expect(fs.readFile(path.join(tempDir, 'entries/created.md'), 'utf8'))
      .resolves.toBe('<h1>Updated</h1>\n')
    expect(
      (await posts()).posts as { id: string }[],
    ).not.toContainEqual(expect.objectContaining({ id }))
  })

  it('loads the current content revision and text for a media type update', async () => {
    const result = await run(
      'post',
      'update', '--id', 'existing-id',
      '--media-type', 'text/html',
    )

    expect(result).toMatchObject({
      manifestRevision: expect.stringMatching(/^sha256:/),
      contentRevision: expect.stringMatching(/^sha256:/),
    })
    await expect(fs.readFile(path.join(tempDir, 'content/existing.md'), 'utf8'))
      .resolves.toBe('# Existing\n')
    await expect(run(
      'post', 'get', '--id', 'existing-id',
    )).resolves.toMatchObject({
      post: {
        content: { mediaType: 'text/html' },
      },
      content: { text: '# Existing\n' },
    })
  })

  it('enters interactive update when no patch fields are given', async () => {
    output = []

    await expect(createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'update', 'existing',
    ])).rejects.toMatchObject({
      name: AdminCliError.name,
      code: 'interactive_tty_required',
    })
    expect(output).toEqual([])
  })
})
