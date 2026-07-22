import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { resolvePackageDistDir } from '../src/utils/distDir'

const RENDERER_PACKAGE = 'test-albaz-renderer'

describe('package renderer resolution', () => {
  let projectRoot: string
  let rendererRoot: string

  beforeEach(async () => {
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-renderer-'))
    rendererRoot = path.join(projectRoot, 'node_modules', RENDERER_PACKAGE)
    await fs.mkdir(path.join(rendererRoot, 'dist'), { recursive: true })
    await fs.writeFile(path.join(projectRoot, 'package.json'), '{}')
  })

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true })
  })

  const writePackage = async (exports: Record<string, string>) => {
    await fs.writeFile(
      path.join(rendererRoot, 'package.json'),
      JSON.stringify({ name: RENDERER_PACKAGE, type: 'module', exports }),
    )
  }

  const resolveRenderer = () => resolvePackageDistDir({
    packageName: RENDERER_PACKAGE,
    projectRoot,
  })

  it('resolves the directory containing an exported prebuilt entry', async () => {
    await writePackage({ './prebuilt': './dist/index.html' })
    await fs.writeFile(path.join(rendererRoot, 'dist/index.html'), '<!doctype html>')

    const result = await resolveRenderer()

    expect(result.isOk).toBe(true)
    if (result.isErr) throw new Error(result.err)
    expect(result.val).toBe(path.join(rendererRoot, 'dist'))
  })

  it('reports a renderer that is not installed in the project', async () => {
    const result = await resolvePackageDistDir({
      packageName: 'missing-albaz-renderer',
      projectRoot,
    })

    expect(result.isErr).toBe(true)
    if (result.isOk) throw new Error('Expected renderer resolution to fail')
    expect(result.err).toContain('missing-albaz-renderer')
    expect(result.err).toContain('Cannot find module')
  })

  it('preserves the package export error for an incompatible renderer', async () => {
    await writePackage({ '.': './index.js' })
    await fs.writeFile(path.join(rendererRoot, 'index.js'), '')

    const result = await resolveRenderer()

    expect(result.isErr).toBe(true)
    if (result.isOk) throw new Error('Expected renderer resolution to fail')
    expect(result.err).toContain('Package subpath')
    expect(result.err).toContain('./prebuilt')
  })

  it('reports an exported entry that is missing from the package', async () => {
    await writePackage({ './prebuilt': './dist/index.html' })

    const result = await resolveRenderer()

    expect(result.isErr).toBe(true)
    if (result.isOk) throw new Error('Expected renderer resolution to fail')
    expect(result.err).toContain('Cannot find module')
    expect(result.err).toContain('index.html')
  })
})
