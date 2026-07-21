import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import connect from 'connect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  installPreviewConfigMiddleware,
  previewConfigInjector,
} from '../src/utils/config'

describe('preview config injection', () => {
  let tempDir: string
  let server: http.Server

  it('uses the typed middleware installer as the Vite preview hook', () => {
    expect(previewConfigInjector().configurePreviewServer).toBe(installPreviewConfigMiddleware)
  })

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-preview-'))
    await fs.mkdir(path.join(tempDir, 'dist'))
    await fs.writeFile(
      path.join(tempDir, 'dist/index.html'),
      '<html><head><script>window.__ALBAZ_BLOG_CONFIG__ = {"old":true};</script></head></html>',
    )
  })

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (! server?.listening) return resolve()
      server.close(error => error ? reject(error) : resolve())
    })
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it.each(['/', '/index.html'])('injects runtime config for %s before static serving', async requestPath => {
    const app = connect()
    installPreviewConfigMiddleware({
      middlewares: app,
      config: {
        root: tempDir,
        build: { outDir: 'dist' },
        preview: { headers: {} },
      },
    })
    app.use((_req, res) => res.end('fallback'))

    server = http.createServer(app)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (! address || typeof address === 'string') throw new Error('Missing test server address')

    const response = await fetch(`http://127.0.0.1:${address.port}${requestPath}`)
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain('window.__ALBAZ_BLOG_CONFIG__')
    expect(html).toContain('My Albaz Blog')
    expect(html).not.toContain('{"old":true}')
  })
})
