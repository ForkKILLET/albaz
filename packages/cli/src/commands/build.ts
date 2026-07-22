import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { createRuntimeConfig, runtimeConfigBuildAsset } from '../utils/runtime'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'

export const build = async () => {
  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  const configLoader = createProjectConfigLoader()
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
