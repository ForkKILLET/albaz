import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RUNTIME_CONFIG_PATH } from '@albaz/schema'
import { build } from '../src/commands/build'

describe('build runtime config', () => {
  let originalCwd: string
  let tempDir: string

  beforeEach(async () => {
    originalCwd = process.cwd()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-build-'))
    await fs.writeFile(path.join(tempDir, 'index.html'), '<!doctype html><title>Test renderer</title>')
    await fs.writeFile(
      path.join(tempDir, 'vite.config.mjs'),
      'export default { build: { outDir: "output" } }',
    )
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      [
        'data:',
        '  endpoint: https://example.test/built-data/',
      ].join('\n'),
    )
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('emits a versioned runtime JSON asset', async () => {
    await build()

    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tempDir, 'output', RUNTIME_CONFIG_PATH), 'utf8'),
    )

    expect(runtimeConfig).toEqual({
      version: 1,
      dataEndpoint: 'https://example.test/built-data/',
    })
  })

  it('uses an explicitly selected Albaz config file', async () => {
    await fs.writeFile(
      path.join(tempDir, 'custom.config.yaml'),
      [
        'data:',
        '  endpoint: https://custom.example/data/',
      ].join('\n'),
    )

    await build({ configFile: 'custom.config.yaml' })

    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tempDir, 'output', RUNTIME_CONFIG_PATH), 'utf8'),
    )
    expect(runtimeConfig).toEqual({
      version: 1,
      dataEndpoint: 'https://custom.example/data/',
    })
  })

  it('refuses unsynchronized local content before starting Vite', async () => {
    await fs.mkdir(path.join(tempDir, 'data/@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'data/content'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, 'data/@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Build Gate' },
        posts: [{
          id: 'post-id',
          route: { path: 'post' },
          title: 'Post',
          summary: '',
          createdAt: '2026-07-23T00:00:00.000Z',
          updatedAt: '2026-07-23T00:00:00.000Z',
          tags: [],
          content: {
            path: 'content/post.md',
            mediaType: 'text/markdown',
          },
        }],
      })}\n`,
    )
    await fs.writeFile(path.join(tempDir, 'data/content/post.md'), '# Post\n')
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      'data:\n  endpoint: ./data\n  localDir: ./data\n',
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(build()).rejects.toThrow(/content is not synchronized/)
    await expect(fs.access(path.join(tempDir, 'output'))).rejects.toThrow()
  })
})
