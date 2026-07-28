import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AdminCliIo } from '../src/context'
import type { PromptRequest } from '../src/prompt'
import type { SelectRequest } from '../src/select'
import { createAdminCli } from '../src/program'

const NOW = '2026-07-28T00:00:00.000Z'

describe('interactive post update', () => {
  let tempDir: string
  let output: string[]
  let io: AdminCliIo

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-update-'))
    output = []
    io = {
      writeOutput: text => output.push(text),
      writeError: () => {},
      color: true,
      isTTY: true,
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'))
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'Update Test' },
      posts: [{
        id: 'stable-id',
        route: { path: 'notes/original.md' },
        title: 'Original',
        summary: 'Before',
        createdAt: NOW,
        updatedAt: NOW,
        tags: ['old'],
        content: {
          path: 'content/original.md',
          mediaType: 'text/markdown',
        },
      }],
    }, null, 2)}\n`)
    await fs.writeFile(
      path.join(tempDir, 'content/original.md'),
      '# Original\n',
    )
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const run = async (
    args: string[],
    prompts: Record<string, string>,
    actions: string[],
    selections: SelectRequest[],
  ): Promise<Record<string, unknown>> => {
    output = []
    await createAdminCli({
      io,
      promptRunner: async (request: PromptRequest) =>
        prompts[request.message] ?? request.defaultValue ?? '',
      selectRunner: async request => {
        selections.push(request)
        if (request.message === 'Media type') return 'text/html'
        const action = actions.shift()
        if (! action) throw new Error('unexpected selection')
        return action
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      'post', 'update', 'notes/original.md',
      ...args,
    ])
    return JSON.parse(output.join('')) as Record<string, unknown>
  }

  it('selects and edits multiple metadata fields before saving', async () => {
    const selections: SelectRequest[] = []
    const result = await run(
      [],
      {
        Title: 'Updated title',
        'Tags (comma-separated; empty clears)': 'dev, notes',
        'Route path': 'notes/updated.md',
      },
      ['title', 'tags', 'route-path', 'media-type', 'save'],
      selections,
    )

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    const firstMenu = selections[0]
    expect(firstMenu?.message).toBe('Edit post metadata')
    expect(firstMenu?.choices).toEqual(expect.arrayContaining([
      expect.objectContaining({
        value: 'title',
        role: 'field',
        description: 'Original',
        descriptionStyle: 'title',
      }),
      expect.objectContaining({
        value: 'route-path',
        role: 'field',
        description: 'notes/original.md',
        descriptionStyle: 'route',
      }),
      expect.objectContaining({ value: 'save' }),
      expect.objectContaining({ value: 'cancel' }),
    ]))

    output = []
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      'post', 'get', '--id', 'stable-id',
    ])
    expect(JSON.parse(output.join(''))).toMatchObject({
      post: {
        id: 'stable-id',
        title: 'Updated title',
        route: { path: 'notes/updated.md' },
        tags: ['dev', 'notes'],
        content: { mediaType: 'text/html' },
      },
      content: { text: '# Original\n' },
    })
  })

  it('supports explicit interactive mode with prefilled options', async () => {
    const result = await run(
      ['--interactive', '--title', 'Prefilled'],
      {},
      ['save'],
      [],
    )

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
  })

  it('can cancel without changing the manifest', async () => {
    const before = await fs.readFile(
      path.join(tempDir, '@albaz/index.json'),
      'utf8',
    )
    const result = await run([], {}, ['cancel'], [])

    expect(result).toEqual({
      cancelled: true,
      reference: {
        kind: 'route',
        value: 'notes/original.md',
      },
    })
    await expect(fs.readFile(
      path.join(tempDir, '@albaz/index.json'),
      'utf8',
    )).resolves.toBe(before)
  })

  it('reports an unchanged save without writing', async () => {
    const before = await fs.readFile(
      path.join(tempDir, '@albaz/index.json'),
      'utf8',
    )
    const result = await run([], {}, ['save'], [])

    expect(result).toMatchObject({
      manifestRevision: expect.stringMatching(/^sha256:/),
      changes: [],
    })
    await expect(fs.readFile(
      path.join(tempDir, '@albaz/index.json'),
      'utf8',
    )).resolves.toBe(before)
  })

  it('detects manifest changes made while the menu is open', async () => {
    const manifestPath = path.join(tempDir, '@albaz/index.json')

    await expect(createAdminCli({
      io,
      promptRunner: async request => request.defaultValue ?? '',
      selectRunner: async () => {
        const manifest = JSON.parse(await fs.readFile(
          manifestPath,
          'utf8',
        )) as { blog: { title: string } }
        manifest.blog.title = 'Changed elsewhere'
        await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
        return 'save'
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'update', '--id', 'stable-id',
      '--interactive',
      '--title', 'Planned title',
    ])).rejects.toMatchObject({
      code: 'revision_conflict',
      resource: 'manifest',
    })
  })
})
