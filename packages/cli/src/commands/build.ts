import * as Vite from 'vite'

import { buildConfigInjector } from '../utils/config'
import { resolveViteConfigPath } from '../utils/utils'
import { logger, viteLogger } from '../utils/logger'

export const build = async () => {
  if (! await resolveViteConfigPath()) {
    logger.fatal(`missing Vite config file`)
  }

  logger.info('building app...')
  await Vite.build({
    plugins: [
      buildConfigInjector(),
    ],
    clearScreen: false,
    customLogger: viteLogger,
  })

  logger.info('build complete')
}
