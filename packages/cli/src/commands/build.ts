import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { createRuntimeConfig, runtimeConfigBuildAsset } from '../utils/runtime'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'
import { prepareBuildData } from '../utils/content'
import { typstBuildAssets } from '../utils/typst'

export interface BuildOptions {
  configFile?: string
}

export const build = async ({ configFile }: BuildOptions = {}) => {
  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  const configLoader = createProjectConfigLoader({ configFile })
  const config = await configLoader.load()
  const typstDir = await prepareBuildData(config)

  logger.info('building app...')
  await Vite.build({
    plugins: [
      ...(typstDir ? [typstBuildAssets(typstDir)] : []),
      runtimeConfigBuildAsset(createRuntimeConfig({
        dataEndpoint: config.data.endpoint,
        typst: config.typst,
      })),
    ],
    clearScreen: false,
    customLogger: viteLogger,
  })

  logger.info('build complete')
}
