import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EditorRunner } from '../src/commands/edit'
import { resolveEditor } from '../src/commands/edit'
import type { AdminCliIo } from '../src/context'
import { PostEditError } from '../src/errors'
import type { PagerRunner } from '../src/pager'
import { resolvePager } from '../src/pager'
import { createAdminCli } from '../src/program'

const NOW = '2026-07-23T00:00:00.000Z'

describe('admin CLI post edit', () => {
  let tempDir: string
  let output: string[]
  let io: AdminCliIo
  let preservedEditDirs: string[]

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-cli-edit-'))
    output = []
    preservedEditDirs = []
    io = {
      writeOutput: text => output.push(text),
      writeError: () => {},
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'Edit Test' },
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
    }, null, 2)}\n`)
    await fs.writeFile(path.join(tempDir, 'content/existing.md'), '# Existing\n')
    vi.stubEnv('ALBAZ_USER_CONFIG', path.join(tempDir, 'missing-user-config.yaml'))
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await Promise.all([
      fs.rm(tempDir, { recursive: true, force: true }),
      ...preservedEditDirs.map(editDir =>
        fs.rm(editDir, { recursive: true, force: true })),
    ])
  })

  const run = async (
    editorRunner: EditorRunner,
    pagerRunner: PagerRunner | undefined,
    ...args: string[]
  ): Promise<Record<string, unknown>> => {
    output = []
    await createAdminCli({ io, editorRunner, pagerRunner }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      ...args,
    ])
    return JSON.parse(output.join('')) as Record<string, unknown>
  }

  it('uses the explicit editor before environment defaults', () => {
    vi.stubEnv('ALBAZ_EDITOR', 'albaz-editor')
    vi.stubEnv('VISUAL', 'visual --wait')
    vi.stubEnv('EDITOR', 'editor')

    expect(resolveEditor('custom --wait')).toBe('custom --wait')
    expect(resolveEditor()).toBe('albaz-editor')
    vi.stubEnv('ALBAZ_EDITOR', '')
    expect(resolveEditor(undefined, 'configured-editor')).toBe('configured-editor')
  })

  it('resolves pager preferences in CLI, environment, and user-config order', () => {
    vi.stubEnv('ALBAZ_PAGER', 'albaz-pager')
    vi.stubEnv('PAGER', 'generic-pager')

    expect(resolvePager('explicit-pager', 'configured-pager'))
      .toBe('explicit-pager')
    expect(resolvePager(false, 'configured-pager')).toBe(false)
    expect(resolvePager(undefined, 'configured-pager')).toBe('albaz-pager')
    vi.stubEnv('ALBAZ_PAGER', '')
    expect(resolvePager(undefined, 'configured-pager')).toBe('configured-pager')
    expect(resolvePager(undefined, false)).toBe(false)
  })

  it('edits a temporary copy and commits it with the captured revisions', async () => {
    let editedFile = ''
    const result = await run(async (editor, filename) => {
      expect(editor).toBe('fake-editor --wait')
      editedFile = filename
      await fs.writeFile(filename, '# Edited\n')
    }, undefined, 'post', 'edit', 'existing-id',
    '--editor', 'fake-editor --wait',
    '--media-type', 'text/html')

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'content/existing.md', kind: 'modified' },
    ])
    expect(result.diff).toContain('-# Existing')
    expect(result.diff).toContain('+# Edited')
    await expect(fs.readFile(path.join(tempDir, 'content/existing.md'), 'utf8'))
      .resolves.toBe('# Edited\n')
    const manifest = JSON.parse(
      await fs.readFile(path.join(tempDir, '@albaz/index.json'), 'utf8'),
    ) as { posts: { content: { mediaType: string } }[] }
    expect(manifest.posts[0]?.content.mediaType).toBe('text/html')
    await expect(fs.access(editedFile)).rejects.toThrow()
  })

  it('does not write when the edited copy is unchanged', async () => {
    const manifestBefore = await fs.readFile(path.join(tempDir, '@albaz/index.json'))
    let editedFile = ''

    const result = await run(async (_editor, filename) => {
      editedFile = filename
    }, undefined, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

    expect(result.changes).toEqual([])
    expect(result.diff).toBe('')
    await expect(fs.readFile(path.join(tempDir, '@albaz/index.json')))
      .resolves.toEqual(manifestBefore)
    await expect(fs.access(editedFile)).rejects.toThrow()
  })

  it('preserves the edited copy instead of overwriting a concurrent change', async () => {
    let editedFile = ''
    const promise = run(async (_editor, filename) => {
      editedFile = filename
      preservedEditDirs.push(path.dirname(filename))
      await fs.writeFile(filename, '# Mine\n')
      await fs.writeFile(
        path.join(tempDir, 'content/existing.md'),
        '# External change\n',
      )
    }, undefined, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

    await expect(promise).rejects.toMatchObject({
      name: PostEditError.name,
      code: 'edit_conflict',
      editedFile: expect.any(String),
    })
    expect(editedFile).not.toBe('')
    expect(output).toEqual([])
    await expect(fs.readFile(editedFile, 'utf8')).resolves.toBe('# Mine\n')
    await expect(fs.readFile(path.join(tempDir, 'content/existing.md'), 'utf8'))
      .resolves.toBe('# External change\n')
  })

  it('preserves the temporary copy when the editor fails', async () => {
    let editedFile = ''
    const promise = run(async (_editor, filename) => {
      editedFile = filename
      preservedEditDirs.push(path.dirname(filename))
      await fs.writeFile(filename, '# Recoverable edit\n')
      throw new Error('editor crashed')
    }, undefined, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

    await expect(promise).rejects.toMatchObject({
      name: PostEditError.name,
      code: 'editor_failed',
      editedFile: expect.any(String),
    })
    expect(editedFile).not.toBe('')
    await expect(fs.readFile(editedFile, 'utf8'))
      .resolves.toBe('# Recoverable edit\n')
  })

  it('shows a human-readable diff with the configured pager on a TTY', async () => {
    io.isTTY = true
    const userConfig = process.env.ALBAZ_USER_CONFIG!
    await fs.writeFile(userConfig, [
      'editor: configured-editor',
      'pager: configured-pager',
      '',
    ].join('\n'))
    let paged: { pager: string, text: string } | undefined

    await createAdminCli({
      io,
      editorRunner: async (editor, filename) => {
        expect(editor).toBe('configured-editor')
        await fs.writeFile(filename, '# Paged edit\n')
      },
      pagerRunner: async (pager, text) => {
        paged = { pager, text }
      },
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'edit', 'existing-id',
    ])

    expect(output.join('')).toContain('Post updated: existing-id')
    expect(output.join('')).not.toContain('+# Paged edit')
    expect(paged).toEqual({
      pager: 'configured-pager',
      text: expect.stringContaining('+# Paged edit'),
    })
  })

  it('forces an explicit pager even when stdout is not a TTY', async () => {
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({
      io,
      editorRunner: async (_editor, filename) => {
        await fs.writeFile(filename, '# Forced pager edit\n')
      },
      pagerRunner,
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'edit', 'existing-id',
      '--editor', 'fake-editor',
      '--pager', 'custom-pager --flag',
    ])

    expect(pagerRunner).toHaveBeenCalledWith(
      'custom-pager --flag',
      expect.stringContaining('+# Forced pager edit'),
    )
    expect(output.join('')).not.toContain('+# Forced pager edit')
  })

  it('prints the diff directly when --no-pager is set', async () => {
    io.isTTY = true
    const pagerRunner = vi.fn<PagerRunner>()

    await createAdminCli({
      io,
      editorRunner: async (_editor, filename) => {
        await fs.writeFile(filename, '# Direct edit\n')
      },
      pagerRunner,
    }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'post', 'edit', 'existing-id',
      '--editor', 'fake-editor',
      '--no-pager',
    ])

    expect(pagerRunner).not.toHaveBeenCalled()
    expect(output.join('')).toContain('+# Direct edit')
  })
})
