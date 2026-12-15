import fs from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { startDevServer } from '../src/commands/dev'

const connectToHmr = (port: number): Promise<string> => new Promise((resolve, reject) => {
  const socket = net.connect(port, '127.0.0.1')
  let response = ''

  const fail = (error: unknown) => {
    socket.destroy()
    reject(error)
  }

  socket.setTimeout(3_000, () => fail(new Error('Timed out connecting to Vite HMR')))
  socket.once('error', fail)
  socket.on('data', chunk => {
    response += chunk.toString('utf8')
    if (response.includes('101 Switching Protocols') && response.includes('"type":"connected"')) {
      socket.destroy()
      resolve(response)
    }
  })
  socket.once('connect', () => {
    socket.write([
      'GET / HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      'Connection: Upgrade',
      'Upgrade: websocket',
      `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`,
      'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Protocol: vite-hmr',
      '',
      '',
    ].join('\r\n'))
  })
})

describe('dev server', () => {
  let originalCwd: string
  let tempDir: string

  beforeEach(async () => {
    originalCwd = process.cwd()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-dev-server-'))
    await fs.writeFile(path.join(tempDir, 'index.html'), '<!doctype html><title>Dev renderer</title>')
    await fs.writeFile(path.join(tempDir, 'vite.config.mjs'), 'export default {}')
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      'data:\n  endpoint: https://example.test/data/\n',
    )
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('shares one HTTP server between Connect and Vite HMR', async () => {
    await fs.appendFile('albaz.config.yaml', '  dev: direct\n  preview: static\n')
    const service = await startDevServer({
      host: '127.0.0.1',
      port: 0,
    })
    const viteClose = vi.spyOn(service.viteServer, 'close')

    try {
      const address = service.server.address()
      if (! address || typeof address === 'string') throw new Error('Missing dev server address')

      const response = await fetch(`http://127.0.0.1:${address.port}/@vite/client`)
      const runtime = await fetch(`http://127.0.0.1:${address.port}/@albaz/runtime.json`)
      expect(await runtime.json()).toMatchObject({ dataEndpoint: 'https://example.test/data/' })
      const client = await response.text()
      const hmrResponse = await connectToHmr(address.port)
      const hmr = service.viteServer.config.server.hmr

      expect(response.status).toBe(200)
      expect(client).not.toContain('24678')
      expect(hmrResponse).toContain('101 Switching Protocols')
      expect(hmrResponse).toContain('"type":"connected"')
      expect(hmr && typeof hmr === 'object' && hmr.server).toBe(service.server)
      expect(service.viteServer.config.server.middlewareMode).toMatchObject({
        server: service.server,
      })
      expect(service.server.listenerCount('request')).toBe(1)
      expect(service.server.listenerCount('upgrade')).toBeGreaterThan(0)
    }
    finally {
      await Promise.all([service.close(), service.close()])
    }

    expect(service.server.listening).toBe(false)
    expect(service.server.listenerCount('request')).toBe(0)
    expect(service.server.listenerCount('upgrade')).toBe(0)
    expect(viteClose).toHaveBeenCalledOnce()
  })

  it('preserves a project that explicitly disables HMR', async () => {
    await fs.writeFile(
      path.join(tempDir, 'vite.config.mjs'),
      'export default { server: { hmr: false } }',
    )
    const service = await startDevServer({
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
    })

    try {
      expect(service.viteServer.config.server.hmr).toBe(false)
    }
    finally {
      await service.close()
    }
  })

  it('loads a separate Vite project while keeping blog config and data relative to cwd', async () => {
    await fs.rm('vite.config.mjs')
    await fs.mkdir('renderer', { recursive: true })
    await fs.mkdir('data/@albaz', { recursive: true })
    await fs.writeFile('renderer/index.html', '<!doctype html><title>Separate renderer</title>')
    await fs.writeFile('renderer/vite.config.mjs', 'export default { server: { hmr: false } }')
    await fs.writeFile('albaz.config.yaml', 'data:\n  localDir: ./data\n')
    const manifest = { version: 1, blog: { title: 'Blog from cwd' }, posts: [] }
    await fs.writeFile('data/@albaz/index.json', JSON.stringify(manifest))

    const service = await startDevServer({ host: '127.0.0.1', port: 0, dataMode: 'static', viteRoot: './renderer' })
    try {
      const address = service.server.address()
      if (! address || typeof address === 'string') throw new Error('Missing dev server address')
      const url = `http://127.0.0.1:${address.port}`

      expect(service.viteServer.config.server.hmr).toBe(false)
      expect(await fetch(`${url}/`).then(response => response.text())).toContain('<title>Separate renderer</title>')
      expect(await fetch(`${url}/data/@albaz/index.json`).then(response => response.json())).toEqual(manifest)
      expect(await fetch(`${url}/@albaz/runtime.json`).then(response => response.json())).toMatchObject({ dataEndpoint: '/data/' })
    }
    finally {
      await service.close()
    }
  })

  it('warns about unsynchronized local content without blocking dev', async () => {
    await fs.mkdir(path.join(tempDir, 'data/@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'data/content'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, 'data/@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Dev Warning' },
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
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const service = await startDevServer({
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
    })
    try {
      expect(consoleError.mock.calls.flat().join('\n'))
        .toContain('content is not synchronized')
      expect(service.server.listening).toBe(true)
    }
    finally {
      await service.close()
    }
  })
})
