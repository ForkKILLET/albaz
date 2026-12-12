import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { openAdminApi } from './api'
import type { AdminApiOptions } from './api'
import { describeError, HttpError } from './errors'

export type { AdminApiOptions } from './api'
export { HttpError } from './errors'

export interface StartAdminServerOptions extends AdminApiOptions {
  port?: number
  /** Supplied by the workspace watcher to preserve a dev session across restarts. */
  sessionToken?: string
  createFrontend?: (server: Server) => Promise<AdminFrontend>
}

export interface AdminFrontend {
  middleware(request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void): void
  close?(): Promise<void>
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
  const token = options.sessionToken ?? randomBytes(32).toString('base64url')
  if (! /^[A-Za-z0-9_-]{43}$/.test(token)) throw new RangeError('Invalid admin session token')
  const api = await openAdminApi(options)
  const authorization = Buffer.from(`Bearer ${token}`)
  let url: URL
  let frontend: AdminFrontend | undefined

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      if (request.headers.host !== url.host || (request.headers.origin && request.headers.origin !== url.origin)) {
        throw new HttpError(403, 'origin_forbidden', 'Request must target the local admin server')
      }
      const target = new URL(request.url ?? '/', url)
      if (target.origin !== url.origin) throw new HttpError(403, 'origin_forbidden', 'Invalid request target')
      if (frontend && target.pathname !== '/api' && ! target.pathname.startsWith('/api/')) {
        frontend.middleware(request, response, error => {
          if (response.headersSent) {
            response.end()
            return
          }
          response.statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number'
            ? error.statusCode : error ? 500 : 404
          response.setHeader('Content-Type', 'text/plain; charset=utf-8')
          response.end(response.statusCode === 404 ? 'Not found' : 'Cannot serve admin frontend')
        })
        return
      }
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
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(JSON.stringify(result))
    }
    catch (cause) {
      const { status, body } = describeError(cause)
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.statusCode = status
      response.end(JSON.stringify(body))
    }
  })

  try {
    frontend = await options.createFrontend?.(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        const address = server.address() as AddressInfo
        url = new URL(`http://localhost:${address.port}`)
        server.off('error', reject)
        resolve()
      })
    })
  }
  catch (error) {
    await frontend?.close?.()
    throw error
  }
  let closePromise: Promise<void> | undefined
  return {
    server,
    url: url!.origin,
    token,
    close: () => closePromise ??= Promise.all([
      new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
      }),
      frontend?.close?.(),
    ]).then(() => undefined),
  }
}
