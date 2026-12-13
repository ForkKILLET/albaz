import http from 'node:http'

import Connect from 'connect'
import serveStatic from 'serve-static'
import { createProxyServer } from 'http-proxy-3'
import type * as Vite from 'vite'
import colors from 'picocolors'

import type { ProjectConfigLoader } from '../config/loader'
import { logger, viteLogger } from './logger'
import { createRuntimeConfig, createRuntimeConfigMiddleware } from './runtime'
import { isDir } from './utils'
import { serveTypst } from './typst'
import { TYPST_ARTIFACT_DIR } from '@albaz/schema'

export type DataMode = 'proxy' | 'static' | 'direct'

export interface ServeOptions {
  port: number
  host: string
  dataDir?: string
  dataMode: DataMode
}

export type ServeType = 'dev' | 'preview'

export type ServeInternalOptions<Type extends ServeType> = ServeOptions & (
  Type extends 'dev'
    ? { httpServer: http.Server, viteServer: Vite.ViteDevServer }
    : { distDir: string }
  ) & { configLoader: ProjectConfigLoader }

export interface ServeResult {
  app: Connect.Server
  server: http.Server
  close(): Promise<void>
}

export async function serve<Type extends ServeType>(type: Type, options: ServeInternalOptions<Type>): Promise<ServeResult> {
  const { host, port, dataMode, configLoader } = options
  const address = `http://${host}:${port}`

  const app = Connect()
  const config = await configLoader.load()
  const servedDataEndpoint = dataMode === 'direct' ? config.data.endpoint : '/data/'

  app.use(createRuntimeConfigMiddleware(async () => {
    const currentConfig = await configLoader.load({ refresh: true })
    return createRuntimeConfig({
      dataEndpoint: dataMode === 'direct' ? currentConfig.data.endpoint : servedDataEndpoint,
      typst: currentConfig.typst,
    })
  }))

  const localData = options.dataDir ?? config.data.localDir
  if (localData && type === 'dev') {
    const render = serveTypst(localData)
    app.use((req, res, next) => {
      if (! req.url?.startsWith(`/${TYPST_ARTIFACT_DIR}/`)) return next()
      void configLoader.load({ refresh: true }).then(current => {
        if (current.typst?.render === 'browser') return next()
        return render(req, res, next)
      }).catch(next)
    })
  }

  if (dataMode === 'static') {
    const dataDir = options.dataDir ?? config.data.localDir
    if (! dataDir) {
      logger.fatal('data directory not specified')
    }
    if (! await isDir(dataDir)) {
      logger.fatal(`data directory ${colors.dim(dataDir)} does not exist`)
    }

    app.use('/data', serveStatic(dataDir, { fallthrough: false }))

    logger.info(`data at ${colors.dim(`${address}/data/`)} (static -> ${colors.dim(dataDir)})`)
  }
  else if (dataMode === 'proxy') {
    const dataEndpoint = config.data.endpoint

    const proxyServer = createProxyServer({
      target: dataEndpoint,
      changeOrigin: true,
    })

    app.use('/data', proxyServer.web.bind(proxyServer))

    logger.info(`data at ${colors.dim(`${address}/data/`)} (proxy -> ${colors.dim(dataEndpoint)})`)
  }
  else if (dataMode === 'direct') {
    logger.info(`data at ${colors.dim(config.data.endpoint)} (direct)`)
  }

  if ('viteServer' in options) {
    app.use(options.viteServer.middlewares)
    options.viteServer.config.customLogger!.info(`blog at ${colors.dim(address)}`)
  }
  else {
    app.use(serveStatic(options.distDir, { fallthrough: false }))
    viteLogger.info(`blog at ${colors.dim(address)}`)
  }

  const handleError: Connect.ErrorHandleFunction = (err, req, res, _next) => {
    logger.error(`data error ${req.method} ${colors.dim(req.url)} - ${err.message}`)
    res.setHeader('Content-Type', 'text/plain')
    res.statusCode = typeof err?.status === 'number' ? err.status : 500
    res.end(`${res.statusCode} ${http.STATUS_CODES[res.statusCode]}\n`)
  }
  app.use(handleError)

  const server = 'httpServer' in options
    ? options.httpServer
    : http.createServer(app)

  if ('httpServer' in options) server.on('request', app)

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => {
        server.off('error', reject)
        resolve()
      })
    })
  }
  catch (error) {
    if ('httpServer' in options) server.off('request', app)
    throw error
  }

  let closePromise: Promise<void> | null = null
  const close = (): Promise<void> => closePromise ??= (async () => {
    const tasks: Promise<void>[] = []

    if (server.listening) {
      tasks.push(
        new Promise<void>((resolve, reject) => {
          server.close(error => error ? reject(error) : resolve())
        })
          .then(() => logger.info('server closed')),
      )
    }

    if ('viteServer' in options) {
      tasks.push(
        options.viteServer.close()
          .then(() => options.viteServer.config.customLogger!.info('vite server closed')),
      )
    }

    const results = await Promise.allSettled(tasks)
    if ('httpServer' in options) server.off('request', app)

    const errors = results
      .filter(result => result.status === 'rejected')
      .map(result => result.reason as unknown)
    if (errors.length) {
      throw new AggregateError(errors, 'failed to close Albaz server')
    }
  })()

  return { app, server, close }
}
