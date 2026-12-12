import fs from 'node:fs/promises'
import path from 'node:path'
import { inspect } from 'node:util'

import equal from 'fast-deep-equal'
import { load as parseYaml } from 'js-yaml'
import colors from 'picocolors'
import { loadConfig } from 'unconfig'
import type { LoadConfigSource } from 'unconfig'

import { logger } from '../utils/logger'
import { ProjectConfig } from './schema'
import type { ProjectConfig as ProjectConfigType } from './schema'

export interface ProjectConfigLoadOptions {
  refresh?: boolean
}

export interface ProjectConfigLoader {
  load(options?: ProjectConfigLoadOptions): Promise<ProjectConfigType>
  readonly source: string | undefined
}

export interface CreateProjectConfigLoaderOptions {
  cwd?: string
  configFile?: string
}

export const createProjectConfigLoader = ({
  cwd = process.cwd(),
  configFile,
}: CreateProjectConfigLoaderOptions = {}): ProjectConfigLoader => {
  const projectRoot = path.resolve(cwd)
  const explicitConfigPath = configFile
    ? path.resolve(projectRoot, configFile)
    : null
  let configCache: ProjectConfigType | null = null
  let source: string | undefined

  const yamlParser = async (filePath: string) =>
    parseYaml(await fs.readFile(filePath, 'utf8'))

  const defaultSources: LoadConfigSource<unknown>[] = [
    {
      files: 'albaz.config',
      extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'json'],
    },
    {
      files: 'albaz.config',
      extensions: ['yaml', 'yml'],
      parser: yamlParser,
    },
  ]

  const explicitSources = (): LoadConfigSource<unknown>[] => {
    if (! explicitConfigPath) return defaultSources

    const extension = path.extname(explicitConfigPath).toLowerCase()
    const supportedExtensions = new Set([
      '',
      '.ts',
      '.mts',
      '.cts',
      '.js',
      '.mjs',
      '.cjs',
      '.json',
      '.yaml',
      '.yml',
    ])
    if (! supportedExtensions.has(extension)) {
      logger.fatal(`unsupported config file extension: ${explicitConfigPath}`)
    }

    return [{
      files: explicitConfigPath,
      extensions: [''],
      ...(extension === '.yaml' || extension === '.yml'
        ? { parser: yamlParser }
        : {}),
    }]
  }

  const load = async ({ refresh = false }: ProjectConfigLoadOptions = {}) => {
    if (configCache && ! refresh) return configCache

    if (explicitConfigPath) {
      const stats = await fs.stat(explicitConfigPath).catch(() => null)
      if (! stats?.isFile()) {
        logger.fatal(`config file does not exist or is not a file: ${explicitConfigPath}`)
      }
    }

    const { config: configRaw, sources } = await loadConfig<unknown>({
      cwd: projectRoot,
      stopAt: path.dirname(projectRoot),
      sources: explicitSources(),
    })

    const { data: config, error } = ProjectConfig.safeParse(configRaw)
    if (error) {
      logger.fatal(colors.red(`config is invalid: ${error.message}`))
    }

    if (! configCache || ! equal(config, configCache)) {
      const verb = configCache ? 'updated' : 'loaded'
      const configSource = sources.length
        ? path.relative(projectRoot, sources[0]) || path.basename(sources[0])
        : 'default'
      logger.debug(
        `config ${verb} from ${colors.dim(configSource)}:\n` +
        inspect(config, { colors: colors.isColorSupported }),
      )
    }

    configCache = config
    source = sources[0]
    return config
  }

  return { load, get source() { return source } }
}
