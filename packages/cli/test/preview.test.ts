import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preview as vitePreview } from 'vite'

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
    await fs.writeFile(
      path.join(tempDir, 'dist/index.html'),
      '<html><head><script>window.__ALBAZ_BLOG_CONFIG__ = {"old":true};</script></head></html>',
    )
    await fs.writeFile(path.join(tempDir, 'dist/assets/app.js'), 'export const ready = true')
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
    vi.clearAllMocks()
  })

  it('serves the built frontend without starting Vite preview', async () => {
    const { server } = await startPreviewServer({
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
      distMode: 'local',
    })

    try {
      const address = server.address()
      if (! address || typeof address === 'string') throw new Error('Missing preview server address')

      const origin = `http://127.0.0.1:${address.port}`
      const [indexResponse, assetResponse] = await Promise.all([
        fetch(`${origin}/`),
        fetch(`${origin}/assets/app.js`),
      ])

      expect(indexResponse.status).toBe(200)
      const indexHtml = await indexResponse.text()
      expect(indexHtml).toContain('window.__ALBAZ_BLOG_CONFIG__')
      expect(indexHtml).toContain('My Albaz Blog')
      expect(indexHtml).not.toContain('{"old":true}')
      expect(assetResponse.status).toBe(200)
      expect(await assetResponse.text()).toBe('export const ready = true')
      expect(vitePreview).not.toHaveBeenCalled()
    }
    finally {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
      })
    }
  })

  it('resolves a custom Vite build output without starting a Vite server', async () => {
    await fs.rename(path.join(tempDir, 'dist'), path.join(tempDir, 'custom-dist'))
    await fs.writeFile(
      path.join(tempDir, 'vite.config.mjs'),
      'export default { build: { outDir: "custom-dist" } }',
    )

    const { server } = await startPreviewServer({
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
      distMode: 'vite',
    })

    try {
      const address = server.address()
      if (! address || typeof address === 'string') throw new Error('Missing preview server address')

      const response = await fetch(`http://127.0.0.1:${address.port}/assets/app.js`)

      expect(response.status).toBe(200)
      expect(await response.text()).toBe('export const ready = true')
      expect(vitePreview).not.toHaveBeenCalled()
    }
    finally {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
      })
    }
  })
})
