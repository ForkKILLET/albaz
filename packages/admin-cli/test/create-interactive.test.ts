import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AdminCliIo } from '../src/context'
import { AdminCliError } from '../src/errors'
import type { PromptRequest } from '../src/prompt'
import { createAdminCli } from '../src/program'

describe('admin CLI interactive post creation', () => {
  let tempDir: string
  let output: string[]
  let errorOutput: string[]
  let io: AdminCliIo

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-create-'))
    output = []
    errorOutput = []
    io = {
      writeOutput: text => output.push(text),
      writeError: text => errorOutput.push(text),
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'Create Test' },
      posts: [],
    }, null, 2)}\n`)
    vi.stubEnv('ALBAZ_USER_CONFIG', path.join(tempDir, 'missing-user-config.yaml'))
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('keeps a new draft unpublished and only consumes it on explicit resume', async () => {
    const privateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-create-drafts-'))
    try {
      const args = ['node', 'albaz-admin', '--data-dir', tempDir, 'post', 'create']
      const source = path.join(tempDir, 'source.md')
      const destination = path.join(tempDir, 'notes/shared.md')
      const manifestFile = path.join(tempDir, '@albaz/index.json')
      const before = await fs.readFile(manifestFile, 'utf8')
      await fs.writeFile(source, '# Shared draft\n')
      const cli = () => createAdminCli({
        io,
        resolveDraftDirectory: () => privateDir,
        editorRunner: async (_editor, file) => {
          expect(await fs.readFile(file, 'utf8')).toBe('# Shared draft\n')
        },
      })
      await cli().parseAsync([...args, '--draft-only', '--title', 'Shared', '--route-path', 'notes/shared',
        '--content-path', 'notes/shared.md', '--media-type', 'text/markdown', '--content-file', source])
      expect(await fs.readFile(manifestFile, 'utf8')).toBe(before)
      await expect(fs.access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(cli().parseAsync(args)).rejects.toMatchObject({ code: 'draft_exists' })
      await cli().parseAsync([...args, '--resume-draft'])
      expect(await fs.readFile(destination, 'utf8')).toBe('# Shared draft\n')
      await expect(cli().parseAsync([...args, '--resume-draft'])).rejects.toMatchObject({ code: 'draft_not_found' })
    }
    finally { await fs.rm(privateDir, { recursive: true, force: true }) }
  })

  it('defaults to interactive creation when no create options are given', async () => {
    vi.stubEnv('ALBAZ_EDITOR', 'fake-editor')
    io.color = true
    const answers = [
      'Interactive post',
      'Created from prompts',
      'one, two',
      '/notes/interactive',
      'notes/interactive',
      'text/markdown',
      'notes/interactive.md',
    ]
    const prompts: PromptRequest[] = []
    let editedFile = ''

    await createAdminCli({
      io,
      promptRunner: async request => {
        prompts.push(request)
        const answer = answers.shift()
        if (answer === undefined) throw new Error('unexpected prompt')
        return answer
      },
      editorRunner: async (editor, filename) => {
        expect(editor).toBe('fake-editor')
        editedFile = filename
        await fs.writeFile(filename, '# Interactive\n')
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      'post', 'create',
    ])

    const result = JSON.parse(output.join('')) as {
      id: string
      changes: { path: string, kind: string }[]
    }
    expect(result.id).not.toBe('')
    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'notes/interactive.md', kind: 'created' },
    ])
    expect(prompts.map(prompt => prompt.message)).toEqual([
      'Title',
      'Summary',
      'Tags (comma-separated)',
      'Route path',
      'Route path',
      'Media type',
      'Content path',
    ])
    expect(prompts.every(prompt => prompt.color === true)).toBe(true)
    expect(errorOutput.join('')).toContain(
      '\u001B[34mnotes/interactive\u001B[39m',
    )
    expect(errorOutput.join('')).toContain(
      '\u001B[35mone, two\u001B[39m',
    )
    await expect(fs.readFile(path.join(tempDir, 'notes/interactive.md'), 'utf8'))
      .resolves.toBe('# Interactive\n')
    await expect(fs.access(editedFile)).rejects.toThrow()

    const manifest = JSON.parse(
      await fs.readFile(path.join(tempDir, '@albaz/index.json'), 'utf8'),
    ) as {
      posts: {
        title: string
        summary: string
        tags: string[]
        route: { path: string }
      }[]
    }
    expect(manifest.posts[0]).toMatchObject({
      title: 'Interactive post',
      summary: 'Created from prompts',
      tags: ['one', 'two'],
      route: { path: 'notes/interactive' },
    })
  })

  it('prompts only for fields missing from mixed interactive options', async () => {
    const contentFile = path.join(tempDir, 'source.md')
    await fs.writeFile(contentFile, '# Supplied\n')
    const prompts: string[] = []

    await createAdminCli({
      io,
      promptRunner: async request => {
        prompts.push(request.message)
        return request.defaultValue ?? ''
      },
      editorRunner: async () => {
        throw new Error('editor should not run')
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      'post', 'create',
      '--interactive',
      '--title', 'Supplied',
      '--summary', 'Summary',
      '--tag', 'one',
      '--route-path', 'supplied',
      '--content-path', 'supplied.md',
      '--content-file', contentFile,
      '--media-type', 'text/markdown',
    ])

    expect(prompts).toEqual([])
    await expect(fs.readFile(path.join(tempDir, 'supplied.md'), 'utf8'))
      .resolves.toBe('# Supplied\n')
  })

  it('keeps required fields strict outside interactive mode', async () => {
    const promise = createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'create',
      '--title', 'Incomplete',
    ])

    await expect(promise).rejects.toMatchObject({
      name: AdminCliError.name,
      code: 'create_option_required',
    })
    expect(output).toEqual([])
  })

  it('preserves the edited file and exposes manifest issues on save failure', async () => {
    const promise = createAdminCli({
      io,
      promptRunner: async () => {
        throw new Error('all fields were supplied')
      },
      editorRunner: async (_editor, filename) => {
        await fs.writeFile(filename, '# Invalid path\n')
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'create',
      '--interactive',
      '--title', 'Invalid',
      '--summary', '',
      '--tag', 'invalid',
      '--route-path', '/invalid',
      '--content-path', '/invalid.md',
      '--media-type', 'text/markdown',
      '--editor', 'fake-editor',
    ])
    const error = await promise.catch((cause: unknown) => cause) as {
      code: string
      editedFile: string
      issues: { path?: string, message: string }[]
    }

    expect(error).toMatchObject({
      code: 'create_save_failed',
      editedFile: expect.any(String),
      issues: [
        {
          path: 'posts.0.route.path',
          message: 'must be a safe relative POSIX path',
        },
        {
          path: 'posts.0.content.path',
          message: 'must be a safe relative POSIX path',
        },
      ],
    })
    await expect(fs.readFile(error.editedFile, 'utf8'))
      .resolves.toBe('# Invalid path\n')
    await fs.rm(path.dirname(error.editedFile), { recursive: true, force: true })
  })
})
