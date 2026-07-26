import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createProjectConfigLoader } from '../src/config/loader'
import { ProjectConfig, ProjectConfigFile } from '../src/config/schema'

const configYaml = (endpoint: string, localDir = './data') => `data:
  endpoint: ${endpoint}
  localDir: ${localDir}
`

describe('ProjectConfig', () => {
  it('applies the current project defaults inside the CLI package', () => {
    expect(ProjectConfig.parse({})).toEqual({
      data: {
        endpoint: './data',
      },
    })
  })

  it('adapts the deprecated blog/dev shape for old projects', () => {
    expect(ProjectConfigFile.parse({
      blog: {
        blogTitle: 'Legacy blog',
        dataEndpoint: 'https://legacy.example/data',
      },
      dev: {
        dataDir: './legacy-data',
      },
    })).toEqual({
      sourceFormat: 'legacy',
      config: {
        data: {
          endpoint: 'https://legacy.example/data',
          localDir: './legacy-data',
        },
        legacyBlogTitle: 'Legacy blog',
      },
    })
  })

  it('rejects mixed current and deprecated fields', () => {
    expect(() => ProjectConfigFile.parse({
      data: { endpoint: './data' },
      blog: { dataEndpoint: './other-data' },
    })).toThrow(/cannot mix data with deprecated blog\/dev/)
  })
})

describe('project config loader', () => {
  let tempDirs: string[]

  beforeEach(() => {
    tempDirs = []
  })

  afterEach(async () => {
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
