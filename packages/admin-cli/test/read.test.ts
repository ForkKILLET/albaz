import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AdminCliIo } from '../src/context'
import { AdminCliError } from '../src/errors'
import type { PagerRunner } from '../src/pager'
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
    vi.stubEnv('ALBAZ_USER_CONFIG', path.join(tempDir, 'user-config.yaml'))
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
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
      count: 1,
      manifestRevision: expect.stringMatching(/^sha256:/),
      posts: [{
        id: 'notes/hello.md',
        route: { path: 'hello' },
        content: { path: 'content/hello.md' },
      }],
    })
  })

  it('selects post fields explicitly for JSON output', async () => {
    await expect(runJson(
      'post',
      '--fields',
      'title,summary,route',
    )).resolves.toEqual({
      count: 1,
      manifestRevision: expect.stringMatching(/^sha256:/),
      posts: [{
        title: 'Hello',
        summary: '',
        route: { path: 'hello' },
      }],
    })
  })

  it('rejects unknown post list fields', async () => {
    await expect(runJson(
      'post',
      '--fields',
      'title,author',
    )).rejects.toMatchObject({
      code: 'post_fields_invalid',
      invalidFields: ['author'],
    })
  })

  it('gets a post by its complete stable id', async () => {
    await expect(runJson(
      'post', 'get', '--id', 'notes/hello.md',
    )).resolves.toMatchObject({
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

  it('selects post metadata fields for JSON get output', async () => {
    await expect(runJson(
      'post', 'get', 'hello',
      '--fields', 'title,summary',
    )).resolves.toEqual({
      post: {
        title: 'Hello',
        summary: '',
      },
      manifestRevision: expect.stringMatching(/^sha256:/),
      content: {
        text: '# Hello\n',
        revision: expect.stringMatching(/^sha256:/),
      },
    })
  })

  it('keeps route and id references in separate namespaces', async () => {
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

    await expect(runJson('post', 'get', 'hello')).resolves.toMatchObject({
      post: { id: 'notes/hello.md', route: { path: 'hello' } },
    })
    await expect(runJson(
      'post', 'get', '--id', 'hello',
    )).resolves.toMatchObject({
      post: { id: 'hello', route: { path: 'other' } },
    })
  })

  it('does not fall back from a route path to a bare id', async () => {
    await expect(runJson(
      'post', 'get', 'notes/hello.md',
    )).rejects.toMatchObject({
      code: 'post_not_found',
    })
  })

  it('uses human-readable output by default', async () => {
    const listed = await runHuman('post')
    expect(listed).toContain('Summary: none')
    expect(listed).toContain('Route: hello')
    expect(listed).not.toContain('ID:')
    await expect(runHuman('blog')).resolves.toMatch(
      /^Blog: CLI Test\nFooter: none\nPosts: 1\nLast updated: .+\nManifest revision: sha256:/,
    )
    const shown = await runHuman('post', 'get', 'hello')
    expect(shown).not.toContain('ID:')
    expect(shown).toContain('Summary: none')
    expect(shown).toMatch(
      /Content revision: sha256:[^\n]+\n\nContent:\n# Hello\n$/,
    )
  })

  it('selects visible metadata fields in human-readable get output', async () => {
    const shown = await runHuman(
      'post', 'get', 'hello',
      '--fields', 'summary,tags',
      '--no-pager',
    )

    expect(shown).toMatch(/^Summary: none\nTags: test\n/)
    expect(shown).not.toMatch(/^Hello\n/)
    expect(shown).not.toContain('Route:')
    expect(shown).not.toContain('Content path:')
    expect(shown).toContain('Content:\n# Hello\n')
  })

  it('selects visible fields in human-readable post lists', async () => {
    const listed = await runHuman(
      'post',
      '--fields',
      'summary,tags',
    )

    expect(listed).toContain('- Summary: none')
    expect(listed).toContain('Tags: test')
    expect(listed).not.toContain('Hello')
    expect(listed).not.toContain('Route:')
    expect(listed).not.toContain('Content:')
    expect(listed).not.toContain('Updated:')
  })

  it('uses the configured pager for human-readable content on a TTY', async () => {
    io.isTTY = true
    await fs.writeFile(process.env.ALBAZ_USER_CONFIG!, 'pager: configured-pager\n')
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({ io, pagerRunner }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'get', 'hello',
    ])

    expect(output).toEqual([])
    expect(pagerRunner).toHaveBeenCalledWith(
      'configured-pager',
      expect.stringMatching(
        /^Hello\nSummary: none\nRoute: hello[\s\S]*\nContent:\n# Hello\n$/,
      ),
    )
  })

  it('forces an explicit pager when stdout is not a TTY', async () => {
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({ io, pagerRunner }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'get', 'hello',
      '--pager', 'custom-pager --flag',
    ])

    expect(output).toEqual([])
    expect(pagerRunner).toHaveBeenCalledWith(
      'custom-pager --flag',
      expect.stringContaining('Content:\n# Hello\n'),
    )
  })

  it('can disable the pager explicitly on a TTY', async () => {
    io.isTTY = true
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({ io, pagerRunner }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'get', 'hello',
      '--no-pager',
    ])

    expect(pagerRunner).not.toHaveBeenCalled()
    expect(output.join('')).toContain('Content:\n# Hello\n')
  })

  it('does not invoke a pager for JSON output', async () => {
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({ io, pagerRunner }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      'post', 'get', 'hello',
      '--pager', 'custom-pager',
    ])

    expect(pagerRunner).not.toHaveBeenCalled()
    expect(JSON.parse(output.join(''))).toMatchObject({
      post: { route: { path: 'hello' } },
      content: { text: '# Hello\n' },
    })
  })

  it('falls back to direct output when the pager fails', async () => {
    io.isTTY = true

    await createAdminCli({
      io,
      pagerRunner: async () => {
        throw new Error('pager failed')
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'get', 'hello',
    ])

    expect(output.join('')).toContain('Content:\n# Hello\n')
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
      'blog',
    ])

    expect(JSON.parse(output.join(''))).toMatchObject({
      blog: { title: 'CLI Test' },
    })
  })

  it('colors only human-readable output when the output supports it', async () => {
    io.color = true

    await expect(runHuman('blog')).resolves.toContain('\u001B[')
    await expect(runJson('blog')).resolves.toMatchObject({
      blog: { title: 'CLI Test' },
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
