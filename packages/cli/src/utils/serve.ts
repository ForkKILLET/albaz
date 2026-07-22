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
    ? { viteServer: Vite.ViteDevServer }
    : { distDir: string }
  ) & { configLoader: ProjectConfigLoader }

export interface ServeResult {
  app: Connect.Server
  server: http.Server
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
      legacyBlogTitle: currentConfig.legacyBlogTitle,
    })
  }))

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

  const server = http.createServer(app)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const handleSigint = () => {
    console.log()

    if ('viteServer' in options) {
      void options.viteServer.close()
      options.viteServer.config.customLogger!.info('vite server closed')
    }

    server.close()
    logger.info('server closed')

    process.exit(0)
  }

  process.once('SIGINT', handleSigint)
  server.once('close', () => process.off('SIGINT', handleSigint))

  return { app, server }
}
