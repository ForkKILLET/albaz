import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { serve } from '../utils/serve'
import type { ServeOptions } from '../utils/serve'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'

export async function dev(options: ServeOptions) {
  const configLoader = createProjectConfigLoader()

  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  const viteServer = await Vite.createServer({
    server: {
      middlewareMode: true,
    },
    clearScreen: false,
    customLogger: viteLogger,
  })

  await serve('dev', {
    ...options,
    configLoader,
    viteServer,
  })
}
