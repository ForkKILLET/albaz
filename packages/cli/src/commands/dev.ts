import http from 'node:http'

import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { serve } from '../utils/serve'
import type { ServeOptions } from '../utils/serve'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'
import { waitForServerShutdown } from '../utils/shutdown'
import { warnIfContentUnsynchronized } from '../utils/content'

export interface DevOptions extends ServeOptions {
  configFile?: string
}

const albazDevServerPlugin = (httpServer: http.Server): Vite.Plugin => ({
  name: 'albaz:dev-server',
  enforce: 'post',
  config(config) {
    const hmr = config.server?.hmr
    if (hmr === false) return

    return {
      server: {
        hmr: {
          ...(typeof hmr === 'object' ? hmr : {}),
          server: httpServer,
        },
      },
    }
  },
})

export async function startDevServer(options: DevOptions) {
  const configLoader = createProjectConfigLoader({
    configFile: options.configFile,
  })
  const httpServer = http.createServer()

  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }
  const config = await configLoader.load()
  await warnIfContentUnsynchronized(options.dataDir ?? config.data.localDir)

  const viteServer = await Vite.createServer({
    server: {
      host: options.host,
      port: options.port,
      middlewareMode: {
        server: httpServer,
      },
    },
    plugins: [
      albazDevServerPlugin(httpServer),
    ],
    clearScreen: false,
    customLogger: viteLogger,
  })

  try {
    const service = await serve('dev', {
      ...options,
      configLoader,
      httpServer,
      viteServer,
    })
    return { ...service, viteServer }
  }
  catch (error) {
    await viteServer.close()
    throw error
  }
}

export async function dev(options: DevOptions): Promise<void> {
  await waitForServerShutdown(await startDevServer(options))
}
