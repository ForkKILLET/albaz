import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import connect from 'connect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { RUNTIME_CONFIG_PATH } from '@albaz/schema'
import {
  createRuntimeConfig,
  createRuntimeConfigMiddleware,
  serializeRuntimeConfig,
  writeRuntimeConfig,
} from '../src/utils/runtime'

const runtimeConfig = createRuntimeConfig({
  dataEndpoint: 'https://example.test/data/',
  legacyBlogTitle: 'Runtime test blog',
})

describe('runtime config', () => {
  let server: http.Server
  let tempDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-runtime-'))
  })

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (! server?.listening) return resolve()
      server.close(error => error ? reject(error) : resolve())
    })
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('derives the versioned browser config without mutating project config', () => {
    const options = {
      dataEndpoint: 'https://source.example/data/',
      legacyBlogTitle: 'A blog',
    }

    expect(createRuntimeConfig({ ...options, dataEndpoint: '/data/' })).toEqual({
      version: 1,
      dataEndpoint: '/data/',
      legacyBlogTitle: 'A blog',
    })
    expect(options.dataEndpoint).toBe('https://source.example/data/')
  })

  it('serves GET and HEAD requests, including query strings, with explicit headers', async () => {
    const app = connect()
    app.use(createRuntimeConfigMiddleware(() => runtimeConfig))
    app.use((_req, res) => {
      res.statusCode = 404
      res.end('fallback')
    })

    server = http.createServer(app)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })

    const address = server.address()
    if (! address || typeof address === 'string') throw new Error('Missing runtime test server address')
    const url = `http://127.0.0.1:${address.port}/${RUNTIME_CONFIG_PATH}?cache-bust=1`
    const expectedBody = serializeRuntimeConfig(runtimeConfig)

    const getResponse = await fetch(url)
    expect(getResponse.status).toBe(200)
    expect(getResponse.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(getResponse.headers.get('x-content-type-options')).toBe('nosniff')
    expect(getResponse.headers.get('cache-control')).toBe('no-store')
    expect(getResponse.headers.get('content-length')).toBe(String(Buffer.byteLength(expectedBody)))
    expect(await getResponse.json()).toEqual(runtimeConfig)

    const headResponse = await fetch(url, { method: 'HEAD' })
    expect(headResponse.status).toBe(200)
    expect(headResponse.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(headResponse.headers.get('x-content-type-options')).toBe('nosniff')
    expect(headResponse.headers.get('cache-control')).toBe('no-store')
    expect(headResponse.headers.get('content-length')).toBe(String(Buffer.byteLength(expectedBody)))
    expect(await headResponse.text()).toBe('')
  })

  it('writes the runtime file under the reserved asset directory', async () => {
    const outputPath = await writeRuntimeConfig(tempDir, runtimeConfig)

    expect(outputPath).toBe(path.join(tempDir, RUNTIME_CONFIG_PATH))
    await expect(fs.readFile(outputPath, 'utf8')).resolves.toBe(serializeRuntimeConfig(runtimeConfig))
  })
})
