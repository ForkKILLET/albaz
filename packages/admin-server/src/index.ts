import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { openAdminApi } from './api'
import type { AdminApiOptions } from './api'
import { describeError, HttpError } from './errors'

export type { AdminApiOptions } from './api'

export interface StartAdminServerOptions extends AdminApiOptions {
  port?: number
}

export interface AdminServer {
  server: Server
  url: string
  token: string
  close(): Promise<void>
}

export const startAdminServer = async (options: StartAdminServerOptions): Promise<AdminServer> => {
  const port = options.port ?? 1802
  if (! Number.isSafeInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid admin server port')
  const api = await openAdminApi(options)
  const token = randomBytes(32).toString('base64url')
  const authorization = Buffer.from(`Bearer ${token}`)
  let url: URL

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      if (request.headers.host !== url.host || (request.headers.origin && request.headers.origin !== url.origin)) {
        throw new HttpError(403, 'origin_forbidden', 'Request must target the local admin server')
      }
      const target = new URL(request.url ?? '/', url)
      if (target.origin !== url.origin) throw new HttpError(403, 'origin_forbidden', 'Invalid request target')
      if (target.pathname === '/' && request.method === 'GET') {
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.end('Albaz local admin API (/api/v1). No web interface installed.\n')
        return
      }
      const supplied = Buffer.from(request.headers.authorization ?? '')
      if (supplied.length !== authorization.length || ! timingSafeEqual(supplied, authorization)) {
        response.setHeader('WWW-Authenticate', 'Bearer')
        throw new HttpError(401, 'unauthorized', 'Admin session token required')
      }
      const result = await api(request, target)
      response.end(JSON.stringify(result))
    }
    catch (cause) {
      const { status, body } = describeError(cause)
      response.statusCode = status
      response.end(JSON.stringify(body))
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      url = new URL(`http://127.0.0.1:${address.port}`)
      server.off('error', reject)
      resolve()
    })
  })
  let closePromise: Promise<void> | undefined
  return {
    server,
    url: url!.origin,
    token,
    close: () => closePromise ??= new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
    }),
  }
}
