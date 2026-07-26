import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { createRuntimeConfig, runtimeConfigBuildAsset } from '../utils/runtime'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'

export interface BuildOptions {
  configFile?: string
}

export const build = async ({ configFile }: BuildOptions = {}) => {
  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  const configLoader = createProjectConfigLoader({ configFile })
  const config = await configLoader.load()

  logger.info('building app...')
  await Vite.build({
    plugins: [
      runtimeConfigBuildAsset(createRuntimeConfig({
        dataEndpoint: config.data.endpoint,
        legacyBlogTitle: config.legacyBlogTitle,
      })),
    ],
    clearScreen: false,
    customLogger: viteLogger,
  })

  logger.info('build complete')
}
