import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AdminCliIo } from '../src/context'
import { AdminCliError } from '../src/errors'
import { createAdminCli } from '../src/program'

const NOW = '2026-07-23T00:00:00.000Z'

describe('admin CLI read commands', () => {
  let tempDir: string
  let output: string[]
  let errorOutput: string[]
  let io: AdminCliIo

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-cli-'))
    output = []
    errorOutput = []
    io = {
      writeOutput: text => output.push(text),
      writeError: text => errorOutput.push(text),
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'CLI Test' },
      posts: [{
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
      }],
    }, null, 2)}\n`)
    await fs.writeFile(path.join(tempDir, 'content/hello.md'), '# Hello\n')
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const runJson = async (...args: string[]): Promise<unknown> => {
    output = []
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir',
      tempDir,
      '--json',
      ...args,
    ])
    expect(errorOutput).toEqual([])
    return JSON.parse(output.join('')) as unknown
  }

  const runHuman = async (...args: string[]): Promise<string> => {
    output = []
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir',
      tempDir,
      ...args,
    ])
    expect(errorOutput).toEqual([])
    return output.join('')
  }

  it('prints a manifest snapshot with its revision', async () => {
    await expect(runJson('snapshot')).resolves.toMatchObject({
      revision: expect.stringMatching(/^sha256:/),
      manifest: {
        blog: { title: 'CLI Test' },
        posts: [{ id: 'notes/hello.md' }],
      },
    })
  })

  it('shows a blog overview from the bare resource', async () => {
    const overview = await runJson('blog')

    expect(overview).toMatchObject({
      blog: { title: 'CLI Test' },
      posts: {
        count: 1,
        lastUpdatedAt: NOW,
      },
      manifestRevision: expect.stringMatching(/^sha256:/),
    })
  })

  it('lists post metadata from the bare resource without reading content', async () => {
    await fs.rm(path.join(tempDir, 'content/hello.md'))

    const listed = await runJson('post')
    expect(listed).toMatchObject({
      manifestRevision: expect.stringMatching(/^sha256:/),
      posts: [{
        id: 'notes/hello.md',
        route: { path: 'hello' },
        content: { path: 'content/hello.md' },
      }],
    })
  })

  it('gets a post by its complete stable id', async () => {
    await expect(runJson('post', 'get', 'notes/hello.md')).resolves.toMatchObject({
      post: { id: 'notes/hello.md' },
      manifestRevision: expect.stringMatching(/^sha256:/),
      content: {
        text: '# Hello\n',
        revision: expect.stringMatching(/^sha256:/),
      },
    })
  })

  it('gets a post by its route path', async () => {
    await expect(runJson('post', 'get', 'hello')).resolves.toMatchObject({
      post: {
        id: 'notes/hello.md',
        route: { path: 'hello' },
      },
      content: { text: '# Hello\n' },
    })
  })

  it('rejects a selector shared by another post id and route path', async () => {
    const manifestPath = path.join(tempDir, '@albaz/index.json')
    const manifest = JSON.parse(
      await fs.readFile(manifestPath, 'utf8'),
    ) as { posts: Record<string, unknown>[] }
    manifest.posts.push({
      id: 'hello',
      route: { path: 'other' },
      title: 'Other',
      summary: '',
      createdAt: NOW,
      updatedAt: NOW,
      tags: [],
      content: {
        path: 'content/other.md',
        mediaType: 'text/markdown',
      },
    })
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    await fs.writeFile(path.join(tempDir, 'content/other.md'), '# Other\n')

    await expect(runJson('post', 'get', 'hello')).rejects.toMatchObject({
      code: 'post_selector_ambiguous',
      selector: 'hello',
      matches: [
        { id: 'hello', routePath: 'other' },
        { id: 'notes/hello.md', routePath: 'hello' },
      ],
    })
  })

  it('uses human-readable output by default', async () => {
    await expect(runHuman('snapshot')).resolves.toMatch(
      /^Blog: CLI Test\nPosts: 1\nManifest revision: sha256:/,
    )
    await expect(runHuman('post')).resolves.toContain(
      'ID: notes/hello.md\n  Route: hello',
    )
    await expect(runHuman('blog')).resolves.toMatch(
      /^Blog: CLI Test\nPosts: 1\nLast updated: .+\nManifest revision: sha256:/,
    )
    await expect(runHuman('post', 'get', 'notes/hello.md')).resolves.toMatch(
      /Content revision: sha256:[^\n]+\n\nContent:\n# Hello\n$/,
    )
  })

  it('can resolve a default data directory supplied by its host CLI', async () => {
    output = []
    await createAdminCli({
      io,
      resolveDataDir: () => tempDir,
    }).parseAsync([
      'node',
      'albaz-admin',
      '--json',
      'snapshot',
    ])

    expect(JSON.parse(output.join(''))).toMatchObject({
      manifest: { blog: { title: 'CLI Test' } },
    })
  })

  it('colors only human-readable output when the output supports it', async () => {
    io.color = true

    await expect(runHuman('snapshot')).resolves.toContain('\u001B[')
    await expect(runJson('snapshot')).resolves.toMatchObject({
      manifest: { blog: { title: 'CLI Test' } },
    })
  })

  it('uses exit code 2 after printing an invalid validation report', async () => {
    await fs.rm(path.join(tempDir, 'content/hello.md'))
    const promise = createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir',
      tempDir,
      '--json',
      'validate',
    ])

    await expect(promise).rejects.toMatchObject({
      name: AdminCliError.name,
      code: 'validation_failed',
      exitCode: 2,
    })
    expect(JSON.parse(output.join(''))).toMatchObject({
      valid: false,
      issues: [{ code: 'content_missing', postId: 'notes/hello.md' }],
    })
  })

  it('formats validation issues for people by default', async () => {
    await fs.rm(path.join(tempDir, 'content/hello.md'))
    const promise = createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir',
      tempDir,
      'validate',
    ])

    await expect(promise).rejects.toMatchObject({
      code: 'validation_failed',
      exitCode: 2,
    })
    expect(output.join('')).toMatch(
      /^Valid: no\nIssues: 1\n\nERROR \[content_missing\] \(post notes\/hello\.md, content\/hello\.md\)/,
    )
  })
})
