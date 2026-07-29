import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RUNTIME_CONFIG_PATH } from '@albaz/schema'
import { exportSite } from '../src/commands/export'

describe('export runtime config', () => {
  let originalCwd: string
  let tempDir: string
  let rendererDistDir: string

  beforeEach(async () => {
    originalCwd = process.cwd()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-export-'))
    const rendererDir = path.join(tempDir, 'node_modules/@albaz/frontend')
    rendererDistDir = path.join(rendererDir, 'renderer-dist')

    await fs.mkdir(path.join(rendererDistDir, 'assets'), { recursive: true })
    await fs.mkdir(path.join(rendererDistDir, '@albaz'), { recursive: true })
    await fs.writeFile(path.join(tempDir, 'package.json'), '{}')
    await fs.writeFile(
      path.join(rendererDir, 'package.json'),
      JSON.stringify({
        name: '@albaz/frontend',
        type: 'module',
        exports: { './prebuilt': './renderer-dist/index.html' },
      }),
    )
    await fs.writeFile(
      path.join(rendererDistDir, 'index.html'),
      '<!doctype html><title>Prebuilt renderer</title>',
    )
    await fs.writeFile(path.join(rendererDistDir, 'assets/app.js'), 'export const ready = true')
    await fs.writeFile(
      path.join(rendererDistDir, RUNTIME_CONFIG_PATH),
      JSON.stringify({ version: 1, dataEndpoint: './old-data/' }),
    )
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      [
        'data:',
        '  endpoint: https://example.test/exported-data/',
      ].join('\n'),
    )
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('copies the renderer unchanged and writes project runtime JSON', async () => {
    await exportSite()

    await expect(fs.readFile(path.join(tempDir, 'dist/index.html'), 'utf8'))
      .resolves.toBe('<!doctype html><title>Prebuilt renderer</title>')
    await expect(fs.readFile(path.join(tempDir, 'dist/assets/app.js'), 'utf8'))
      .resolves.toBe('export const ready = true')

    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tempDir, 'dist', RUNTIME_CONFIG_PATH), 'utf8'),
    )
    expect(runtimeConfig).toEqual({
      version: 1,
      dataEndpoint: 'https://example.test/exported-data/',
    })
  })

  it('checks local content before replacing an existing dist', async () => {
    await fs.mkdir(path.join(tempDir, 'data/@albaz'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, 'data/@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Export Gate' },
        posts: [{
          id: 'missing-post',
          route: { path: 'missing' },
          title: 'Missing',
          summary: '',
          createdAt: '2026-07-23T00:00:00.000Z',
          updatedAt: '2026-07-23T00:00:00.000Z',
          tags: [],
          content: {
            path: 'missing.md',
            mediaType: 'text/markdown',
          },
        }],
      })}\n`,
    )
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      'data:\n  endpoint: ./data\n  localDir: ./data\n',
    )
    await fs.mkdir(path.join(tempDir, 'dist'))
    await fs.writeFile(path.join(tempDir, 'dist/keep.txt'), 'keep')
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(exportSite()).rejects.toThrow(/content is not synchronized/)
    await expect(fs.readFile(path.join(tempDir, 'dist/keep.txt'), 'utf8'))
      .resolves.toBe('keep')
  })
})
