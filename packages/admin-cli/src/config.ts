import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { load as parseYaml } from 'js-yaml'
import z from 'zod'

import { AdminCliError } from './errors'

export const UserConfig = z
  .object({
    editor: z.string().trim().min(1).optional(),
    pager: z.union([
      z.string().trim().min(1),
      z.literal(false),
    ]).optional(),
  })
  .strict()
  .prefault({})
export type UserConfig = z.infer<typeof UserConfig>

export interface UserConfigPathOptions {
  env?: NodeJS.ProcessEnv
  homeDir?: string
}

export const resolveUserConfigPath = ({
  env = process.env,
  homeDir = os.homedir(),
}: UserConfigPathOptions = {}): string => {
  if (env.ALBAZ_USER_CONFIG) return path.resolve(env.ALBAZ_USER_CONFIG)
  const configRoot = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME
    : path.join(homeDir, '.config')
  return path.join(configRoot, 'albaz', 'config.yaml')
}

export interface LoadUserConfigOptions extends UserConfigPathOptions {
  configFile?: string
}

export const loadUserConfig = async ({
  configFile,
  ...pathOptions
}: LoadUserConfigOptions = {}): Promise<UserConfig> => {
  const configPath = configFile
    ? path.resolve(configFile)
    : resolveUserConfigPath(pathOptions)

  let source: string
  try {
    source = await fs.readFile(configPath, 'utf8')
  }
  catch (cause) {
    if (
      cause instanceof Error
      && 'code' in cause
      && cause.code === 'ENOENT'
    ) return UserConfig.parse({})
    throw new AdminCliError(
      'user_config_unreadable',
      `Cannot read user config: ${configPath}`,
      1,
      { cause },
    )
  }

  let raw: unknown
  try {
    raw = parseYaml(source)
  }
  catch (cause) {
    throw new AdminCliError(
      'user_config_invalid',
      `Cannot parse user config: ${configPath}`,
      1,
      { cause },
    )
  }

  const result = UserConfig.safeParse(raw)
  if (! result.success) {
    throw new AdminCliError(
      'user_config_invalid',
      `User config is invalid: ${configPath}\n${result.error.message}`,
    )
  }
  return result.data
}
