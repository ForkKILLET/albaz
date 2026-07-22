import fs from 'node:fs/promises'
import path from 'node:path'
import { inspect } from 'node:util'

import equal from 'fast-deep-equal'
import { load as parseYaml } from 'js-yaml'
import colors from 'picocolors'
import { loadConfig } from 'unconfig'

import { logger } from '../utils/logger'
import { ProjectConfigFile } from './schema'
import type { ResolvedProjectConfig } from './schema'

export interface ProjectConfigLoadOptions {
  refresh?: boolean
}

export interface ProjectConfigLoader {
  load(options?: ProjectConfigLoadOptions): Promise<ResolvedProjectConfig>
}

export interface CreateProjectConfigLoaderOptions {
  cwd?: string
}

export const createProjectConfigLoader = ({
  cwd = process.cwd(),
}: CreateProjectConfigLoaderOptions = {}): ProjectConfigLoader => {
  const projectRoot = path.resolve(cwd)
  let configCache: ResolvedProjectConfig | null = null
  let sourceFormatCache: 'current' | 'legacy' | null = null

  const load = async ({ refresh = false }: ProjectConfigLoadOptions = {}) => {
    if (configCache && ! refresh) return configCache

    const { config: configRaw, sources } = await loadConfig<unknown>({
      cwd: projectRoot,
      sources: [
        {
          files: 'albaz.config',
          extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'],
        },
        {
          files: 'albaz.config',
          extensions: ['yaml', 'yml'],
          parser: async filePath => parseYaml(await fs.readFile(filePath, 'utf8')),
        },
      ],
    })

    const { data: parsed, error } = ProjectConfigFile.safeParse(configRaw)
    if (error) {
      logger.fatal(colors.red(`config is invalid: ${error.message}`))
    }
    const { config, sourceFormat } = parsed

    if (! configCache || sourceFormat !== sourceFormatCache || ! equal(config, configCache)) {
      if (sourceFormat === 'legacy') {
        logger.warn(
          'blog/dev project config fields are deprecated; migrate to data.endpoint and data.localDir',
        )
      }

      const verb = configCache ? 'updated' : 'loaded'
      logger.info(
        `config ${verb} from ${sources.length ? colors.dim(sources[0]) : 'default'}:\n` +
        inspect(config, { colors: true }),
      )
    }

    configCache = config
    sourceFormatCache = sourceFormat
    return config
  }

  return { load }
}
