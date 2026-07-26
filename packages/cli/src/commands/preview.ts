import path from 'node:path'

import * as Vite from 'vite'

import { createProjectConfigLoader } from '../config/loader'
import { serve } from '../utils/serve'
import type { DataMode } from '../utils/serve'
import { getDistDir } from '../utils/distDir'
import type { DistMode } from '../utils/distDir'
import { viteLogger } from '../utils/logger'
import { waitForServerShutdown } from '../utils/shutdown'

export interface Options {
  port: number
  host: string
  dataDir?: string
  configFile?: string
  distMode: DistMode | 'auto'
  dataMode: DataMode
}

export async function startPreviewServer(options: Options) {
  const configLoader = createProjectConfigLoader({
    configFile: options.configFile,
  })
  const outDir = await getDistDir({
    distMode: options.distMode,
  })

  const distDir = outDir
    ? path.resolve(outDir)
    : await Vite
        .resolveConfig(
          {
            clearScreen: false,
            customLogger: viteLogger,
          },
          'serve',
          'production',
          'production',
          true,
        )
        .then(config => path.resolve(config.root, config.build.outDir))

  return serve('preview', {
    ...options,
    configLoader,
    distDir,
  })
}

export async function preview(options: Options): Promise<void> {
  await waitForServerShutdown(await startPreviewServer(options))
}
