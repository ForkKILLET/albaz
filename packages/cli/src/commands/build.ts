import * as Vite from 'vite'

import { configManager } from '../utils/config'
import { createRuntimeConfig, runtimeConfigBuildAsset } from '../utils/runtime'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'

export const build = async () => {
  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  const { blog: blogConfig } = await configManager.load()

  logger.info('building app...')
  await Vite.build({
    plugins: [
      runtimeConfigBuildAsset(createRuntimeConfig(blogConfig)),
    ],
    clearScreen: false,
    customLogger: viteLogger,
  })

  logger.info('build complete')
}
