import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  loadUserConfig,
  resolveUserConfigPath,
} from '../src/config'
import { AdminCliError } from '../src/errors'

describe('admin CLI user config', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    await Promise.all(tempDirs.map(tempDir =>
      fs.rm(tempDir, { recursive: true, force: true })))
    tempDirs.length = 0
  })

  const createTempDir = async (): Promise<string> => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-user-config-'))
    tempDirs.push(tempDir)
    return tempDir
  }

  it('uses the XDG config directory without mixing project config', () => {
    expect(resolveUserConfigPath({
      env: { XDG_CONFIG_HOME: '/tmp/xdg-config' },
      homeDir: '/home/example',
    })).toBe('/tmp/xdg-config/albaz/config.yaml')
    expect(resolveUserConfigPath({
      env: {},
      homeDir: '/home/example',
    })).toBe('/home/example/.config/albaz/config.yaml')
  })

  it('returns defaults when the user config does not exist', async () => {
    const tempDir = await createTempDir()

    await expect(loadUserConfig({
      configFile: path.join(tempDir, 'missing.yaml'),
    })).resolves.toEqual({})
  })

  it('loads editor and pager preferences', async () => {
    const tempDir = await createTempDir()
    const configFile = path.join(tempDir, 'config.yaml')
    await fs.writeFile(configFile, [
      'editor: nvim',
      'pager: less -FRX',
    ].join('\n'))

    await expect(loadUserConfig({ configFile })).resolves.toEqual({
      editor: 'nvim',
      pager: 'less -FRX',
    })
  })

  it('accepts a disabled pager and rejects unknown fields', async () => {
    const tempDir = await createTempDir()
    const configFile = path.join(tempDir, 'config.yaml')
    await fs.writeFile(configFile, 'pager: false\n')
    await expect(loadUserConfig({ configFile })).resolves.toEqual({
      pager: false,
    })

    await fs.writeFile(configFile, 'theme: dark\n')
    await expect(loadUserConfig({ configFile })).rejects.toBeInstanceOf(
      AdminCliError,
    )
  })
})
