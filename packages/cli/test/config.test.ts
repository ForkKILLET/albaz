import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createProjectConfigLoader } from '../src/config/loader'
import { ProjectConfig } from '@albaz/schema'
import { logger } from '../src/utils/logger'

const configYaml = (endpoint: string, localDir = './data') => `data:
  endpoint: ${endpoint}
  localDir: ${localDir}
`

describe('ProjectConfig', () => {
  it('validates serving and build modes independently', () => {
    const data = { dev: 'proxy', preview: 'direct', build: 'local', localDir: './data' }
    expect(ProjectConfig.parse({ data }).data).toMatchObject(data)
    expect(() => ProjectConfig.parse({ data: { build: 'local' } })).toThrow(/data.localDir/)
    expect(() => ProjectConfig.parse({ data: { build: 'static' } })).toThrow()
    expect(() => ProjectConfig.parse({ data: { preview: 'remote' } })).toThrow()
  })

  it('configures publication by deployment method and keeps read-only deployment configuration valid', () => {
    expect(ProjectConfig.parse({ deployment: { site: 'https://example.test/blog/' } }).deployment).toEqual({ site: 'https://example.test/blog/' })
    expect(ProjectConfig.parse({ deployment: { using: 'git', remote: 'origin', branch: 'main' } }).deployment).toEqual({ using: 'git', remote: 'origin', branch: 'main' })
    expect(() => ProjectConfig.parse({ deployment: { using: 's3' } })).toThrow()
    expect(() => ProjectConfig.parse({ deployment: { remote: 'origin' } })).toThrow()
  })
  it('applies the current project defaults inside the CLI package', () => {
    expect(ProjectConfig.parse({})).toEqual({
      data: {
        endpoint: './data',
      },
    })
  })

  it('rejects removed blog/dev config keys', () => {
    expect(() => ProjectConfig.parse({
      blog: {
        blogTitle: 'Legacy blog',
        dataEndpoint: 'https://legacy.example/data',
      },
      dev: {
        dataDir: './legacy-data',
      },
    })).toThrow()
    expect(() => ProjectConfig.parse({
      data: { endpoint: './data' },
      blog: { dataEndpoint: './other-data' },
    })).toThrow()
  })
})

describe('project config loader', () => {
  let tempDirs: string[]

  beforeEach(() => {
    tempDirs = []
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(tempDirs.map(tempDir => fs.rm(tempDir, { recursive: true, force: true })))
  })

  const createProject = async (endpoint: string): Promise<string> => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-config-'))
    tempDirs.push(projectRoot)
    await fs.writeFile(path.join(projectRoot, 'albaz.config.yaml'), configYaml(endpoint))
    return projectRoot
  }

  it('keeps its cache scoped to one project root', async () => {
    const firstRoot = await createProject('https://first.example/data')
    const secondRoot = await createProject('https://second.example/data')

    const firstLoader = createProjectConfigLoader({ cwd: firstRoot })
    const secondLoader = createProjectConfigLoader({ cwd: secondRoot })

    await expect(firstLoader.load()).resolves.toMatchObject({
      data: { endpoint: 'https://first.example/data' },
    })
    await expect(secondLoader.load()).resolves.toMatchObject({
      data: { endpoint: 'https://second.example/data' },
    })
  })

  it('reports a loaded config at debug level with a project-relative path', async () => {
    const projectRoot = await createProject('https://debug.example/data')
    const debug = vi.spyOn(logger, 'debug')

    await createProjectConfigLoader({ cwd: projectRoot }).load()

    expect(debug).toHaveBeenCalledOnce()
    const message = String(debug.mock.calls[0]?.[0])
    expect(message).toContain('config loaded from')
    expect(message).toContain('albaz.config.yaml')
    expect(message).not.toContain(projectRoot)
  })

  it('discovers config only in the selected working directory', async () => {
    const parentRoot = await createProject('https://parent.example/data')
    const projectRoot = path.join(parentRoot, 'nested-project')
    await fs.mkdir(projectRoot)

    const configLoader = createProjectConfigLoader({ cwd: projectRoot })

    await expect(configLoader.load()).resolves.toEqual({
      data: { endpoint: './data' },
    })
  })

  it('loads an explicitly selected config file relative to the working directory', async () => {
    const projectRoot = await createProject('https://default.example/data')
    const configDir = path.join(projectRoot, 'config')
    await fs.mkdir(configDir)
    await fs.writeFile(
      path.join(configDir, 'custom.yaml'),
      configYaml('https://custom.example/data', './custom-data'),
    )

    const configLoader = createProjectConfigLoader({
      cwd: projectRoot,
      configFile: 'config/custom.yaml',
    })

    await expect(configLoader.load()).resolves.toEqual({
      data: {
        endpoint: 'https://custom.example/data',
        localDir: './custom-data',
      },
    })
  })

  it('rejects a missing explicitly selected config file', async () => {
    const projectRoot = await createProject('https://default.example/data')
    const configLoader = createProjectConfigLoader({
      cwd: projectRoot,
      configFile: 'missing.yaml',
    })

    await expect(configLoader.load()).rejects.toThrow(
      /config file does not exist or is not a file/,
    )
  })

  it('reloads a changed config only when refresh is requested', async () => {
    const projectRoot = await createProject('https://before.example/data')
    const configPath = path.join(projectRoot, 'albaz.config.yaml')
    const configLoader = createProjectConfigLoader({ cwd: projectRoot })

    await expect(configLoader.load()).resolves.toMatchObject({
      data: { endpoint: 'https://before.example/data' },
    })

    await fs.writeFile(configPath, configYaml('https://after.example/data', './content'))

    await expect(configLoader.load()).resolves.toMatchObject({
      data: { endpoint: 'https://before.example/data', localDir: './data' },
    })
    await expect(configLoader.load({ refresh: true })).resolves.toMatchObject({
      data: {
        endpoint: 'https://after.example/data',
        localDir: './content',
      },
    })
  })
})
