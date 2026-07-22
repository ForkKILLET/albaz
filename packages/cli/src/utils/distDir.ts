import { createRequire } from 'node:module'
import path from 'node:path'

import colors from 'picocolors'

import { logger } from './logger'
import { isDir, isFile, resolveViteConfigPath } from './utils'
import { Err, Ok } from 'fk-result'
import type { Result } from 'fk-result'

export type DistMode = 'prebuilt' | 'local' | 'vite'

export interface GetDistDirOptions {
  distMode: DistMode | 'auto'
}

type DistDirResolver = () => Promise<Result<string | undefined, string>>

const DEFAULT_RENDERER_PACKAGE = '@albaz/frontend'

export interface ResolvePackageDistDirOptions {
  packageName?: string
  projectRoot?: string
}

export const resolvePackageDistDir = async ({
  packageName = DEFAULT_RENDERER_PACKAGE,
  projectRoot = process.cwd(),
}: ResolvePackageDistDirOptions = {}): Promise<Result<string | undefined, string>> => {
  try {
    const requireFromProject = createRequire(path.resolve(projectRoot, 'package.json'))
    const entryPath = requireFromProject.resolve(`${packageName}/prebuilt`)
    if (! await isFile(entryPath)) {
      return Err(`renderer entry does not exist: ${entryPath}`)
    }
    return Ok(path.dirname(entryPath))
  }
  catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return Err(`could not resolve renderer ${colors.green(packageName)}: ${message}`)
  }
}

const DIST_DIR_RESOLVERS: Record<DistMode, DistDirResolver> = {
  vite: async () => {
    const hasViteConfig = await resolveViteConfigPath()
    return hasViteConfig
      ? Ok(undefined)
      : Err('missing Vite config file')
  },

  prebuilt: resolvePackageDistDir,

  local: async () => {
    return await isDir('./dist')
      ? Ok('./dist')
      : Err('local dist directory does not exist')
  },
}

const DIST_MODE_ORDER: DistMode[] = ['vite', 'local', 'prebuilt']

export const getDistDir = async ({ distMode }: GetDistDirOptions): Promise<string | undefined> => {
  for (const mode of DIST_MODE_ORDER) {
    if (distMode !== 'auto' && distMode !== mode) continue

    const result = await DIST_DIR_RESOLVERS[mode]()
    if (result.isOk) {
      const distDir = result.val
      logger.info(`using dist ${colors.dim(distDir)} under mode ${colors.green(mode)}`)
      return distDir
    }
    if (distMode !== 'auto') {
      logger.fatal(`could not resolve dist under mode ${colors.green(mode)}:\n` + result.err)
    }
  }

  logger.fatal('could not resolve dist directory under any dist mode')
}
