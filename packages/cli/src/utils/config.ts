import fs from 'node:fs/promises'
import { inspect } from 'node:util'

import { loadConfig } from 'unconfig'
import { load as parseYaml } from 'js-yaml'
import equal from 'fast-deep-equal'
import colors from 'picocolors'

import { Config } from '@albaz/schema'
import { logger } from './logger'

export interface ConfigLoadOptions {
  ignoreCache?: boolean
}

export interface ConfigManager {
  load(options?: ConfigLoadOptions): Promise<Config>
}

export const createConfigManager = (): ConfigManager => {
  let configCache: Config | null = null

  const load = async ({ ignoreCache = true }: ConfigLoadOptions = {}) => {
    if (configCache && ! ignoreCache) return configCache

    const { config: configRaw, sources } = await loadConfig<Config>({
      sources: [
        {
          files: 'albaz.config',
          extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'yml'],
        },
        {
          files: 'albaz.config',
          extensions: ['yaml', 'yml'],
          parser: async path => parseYaml(await fs.readFile(path, 'utf8')) as any,
        }
      ],
    })

    const { data: config, error } = Config.safeParse(configRaw)
    if (error) {
      logger.fatal(colors.red(`config is invalid: ${error.message}`))
    }

    if (! configCache || ! equal(config, configCache)) {
      const verb = configCache ? 'updated' : 'loaded'
      logger.info(
        `config ${verb} from ${sources.length ? colors.dim(sources[0]) : 'default'}:\n` +
        inspect(config, { colors: true })
      )
    }

    return configCache = config
  }

  return {
    load,
  }
}

export const configManager = createConfigManager()
