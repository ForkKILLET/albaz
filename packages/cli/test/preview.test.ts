import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preview as vitePreview } from 'vite'

import { RUNTIME_CONFIG_PATH } from '@albaz/schema'
import { startPreviewServer } from '../src/commands/preview'

vi.mock('vite', async (importOriginal) => {
  const vite = await importOriginal<typeof import('vite')>()

  return {
    ...vite,
    preview: vi.fn(() => {
      throw new Error('Vite preview must not be started')
    }),
  }
})

describe('preview server', () => {
  let originalCwd: string
  let tempDir: string

  beforeEach(async () => {
    originalCwd = process.cwd()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-preview-server-'))
    await fs.mkdir(path.join(tempDir, 'dist/assets'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'data/@albaz'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, 'dist/index.html'),
      '<!doctype html><title>Test renderer</title>',
    )
    await fs.writeFile(path.join(tempDir, 'dist/assets/app.js'), 'export const ready = true')
    await fs.writeFile(path.join(tempDir, 'data/@albaz/index.json'), '{"posts":[]}')
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
    vi.clearAllMocks()
  })

  it('serves the built frontend without starting Vite preview', async () => {
    await fs.writeFile('albaz.config.yaml', 'data: { dev: direct, preview: static, localDir: ./data }')
    const sigintListeners = process.listenerCount('SIGINT')
    const sigtermListeners = process.listenerCount('SIGTERM')
    const service = await startPreviewServer({
      host: '127.0.0.1',
      port: 0,
      distMode: 'local',
    })
    const { server } = service

    try {
      expect(process.listenerCount('SIGINT')).toBe(sigintListeners)
      expect(process.listenerCount('SIGTERM')).toBe(sigtermListeners)

      const address = server.address()
      if (! address || typeof address === 'string') throw new Error('Missing preview server address')

      const origin = `http://127.0.0.1:${address.port}`
      expect(await fetch(`${origin}/data/@albaz/index.json`).then(res => res.json())).toEqual({ posts: [] })
      const [indexResponse, assetResponse, runtimeResponse] = await Promise.all([
        fetch(`${origin}/`),
        fetch(`${origin}/assets/app.js`),
        fetch(`${origin}/@albaz/runtime.json`),
      ])

      expect(indexResponse.status).toBe(200)
      expect(await indexResponse.text()).toBe('<!doctype html><title>Test renderer</title>')
      expect(assetResponse.status).toBe(200)
      expect(await assetResponse.text()).toBe('export const ready = true')
      expect(runtimeResponse.status).toBe(200)
      const runtimeConfig = await runtimeResponse.json()
      expect(runtimeConfig).toMatchObject({ version: 1, dataEndpoint: '/data/' })
      expect(JSON.stringify(runtimeConfig)).not.toContain('127.0.0.1')
      expect(JSON.stringify(runtimeConfig)).not.toContain(':0')
      expect(vitePreview).not.toHaveBeenCalled()
    }
    finally {
      await Promise.all([service.close(), service.close()])
    }
  })

  it('resolves a custom Vite build output without starting a Vite server', async () => {
    await fs.rename(path.join(tempDir, 'dist'), path.join(tempDir, 'custom-dist'))
    await fs.writeFile(
      path.join(tempDir, 'vite.config.mjs'),
      'export default { build: { outDir: "custom-dist" } }',
    )

    const service = await startPreviewServer({
      host: '127.0.0.1',
      port: 0,
      distMode: 'vite',
    })
    const { server } = service

    try {
      const address = server.address()
      if (! address || typeof address === 'string') throw new Error('Missing preview server address')

      const response = await fetch(`http://127.0.0.1:${address.port}/assets/app.js`)
      const runtime = await fetch(`http://127.0.0.1:${address.port}/@albaz/runtime.json`)
      expect(await runtime.json()).toMatchObject({ dataEndpoint: './data' })

      expect(response.status).toBe(200)
      expect(await response.text()).toBe('export const ready = true')
      expect(vitePreview).not.toHaveBeenCalled()
    }
    finally {
      await service.close()
    }
  })

  it('reloads project config for runtime requests within one server lifecycle', async () => {
    const configPath = path.join(tempDir, 'albaz.config.yaml')
    await fs.writeFile(configPath, `data:
  endpoint: https://before.example/data
  preview: static
`)

    const service = await startPreviewServer({
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
      distMode: 'local',
    })
    const { server } = service

    try {
      const address = server.address()
      if (! address || typeof address === 'string') throw new Error('Missing preview server address')

      const runtimeUrl = `http://127.0.0.1:${address.port}/${RUNTIME_CONFIG_PATH}`
      await expect(fetch(runtimeUrl).then(response => response.json())).resolves.toMatchObject({
        dataEndpoint: 'https://before.example/data',
      })

      await fs.writeFile(configPath, `data:
  endpoint: https://after.example/data
`)

      await expect(fetch(runtimeUrl).then(response => response.json())).resolves.toMatchObject({
        dataEndpoint: 'https://after.example/data',
      })
    }
    finally {
      await service.close()
    }
  })
})
