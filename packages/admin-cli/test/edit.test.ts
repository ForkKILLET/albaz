import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EditorRunner } from '../src/commands/edit'
import { resolveEditor } from '../src/commands/edit'
import type { AdminCliIo } from '../src/context'
import { PostEditError } from '../src/errors'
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
    ...args: string[]
  ): Promise<Record<string, unknown>> => {
    output = []
    await createAdminCli({ io, editorRunner }).parseAsync([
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

  it('edits a temporary copy and commits it with the captured revisions', async () => {
    let editedFile = ''
    const result = await run(async (editor, filename) => {
      expect(editor).toBe('fake-editor --wait')
      editedFile = filename
      await fs.writeFile(filename, '# Edited\n')
    }, 'post', 'edit', 'existing-id',
    '--editor', 'fake-editor --wait',
    '--media-type', 'text/html')

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'content/existing.md', kind: 'modified' },
    ])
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
    }, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

    expect(result.changes).toEqual([])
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
    }, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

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
    }, 'post', 'edit', 'existing-id', '--editor', 'fake-editor')

    await expect(promise).rejects.toMatchObject({
      name: PostEditError.name,
      code: 'editor_failed',
      editedFile: expect.any(String),
    })
    expect(editedFile).not.toBe('')
    await expect(fs.readFile(editedFile, 'utf8'))
      .resolves.toBe('# Recoverable edit\n')
  })
})
