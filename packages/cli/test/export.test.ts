import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { revisionOf } from '@albaz/admin-core'
import { RUNTIME_CONFIG_PATH, typstArtifactPath } from '@albaz/schema'
import { exportSite } from '../src/commands/export'

describe('export runtime config', () => {
  let originalCwd: string
  let tempDir: string
  let rendererDistDir: string

  beforeEach(async () => {
    originalCwd = process.cwd()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-export-'))
    const rendererDir = path.join(tempDir, 'node_modules/@albaz/frontend')
    rendererDistDir = path.join(rendererDir, 'renderer-dist')

    await fs.mkdir(path.join(rendererDistDir, 'assets'), { recursive: true })
    await fs.mkdir(path.join(rendererDistDir, '@albaz'), { recursive: true })
    await fs.writeFile(path.join(tempDir, 'package.json'), '{}')
    await fs.writeFile(
      path.join(rendererDir, 'package.json'),
      JSON.stringify({
        name: '@albaz/frontend',
        type: 'module',
        exports: { './prebuilt': './renderer-dist/index.html' },
      }),
    )
    await fs.writeFile(
      path.join(rendererDistDir, 'index.html'),
      '<!doctype html><title>Prebuilt renderer</title>',
    )
    await fs.writeFile(path.join(rendererDistDir, 'assets/app.js'), 'export const ready = true')
    await fs.writeFile(
      path.join(rendererDistDir, RUNTIME_CONFIG_PATH),
      JSON.stringify({ version: 1, dataEndpoint: './old-data/' }),
    )
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      [
        'data:',
        '  endpoint: https://example.test/exported-data/',
      ].join('\n'),
    )
    process.chdir(tempDir)
  })

  afterEach(async () => {
    process.chdir(originalCwd)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('copies the renderer unchanged and writes project runtime JSON', async () => {
    await exportSite()

    await expect(fs.readFile(path.join(tempDir, 'dist/index.html'), 'utf8'))
      .resolves.toBe('<!doctype html><title>Prebuilt renderer</title>')
    await expect(fs.readFile(path.join(tempDir, 'dist/assets/app.js'), 'utf8'))
      .resolves.toBe('export const ready = true')

    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tempDir, 'dist', RUNTIME_CONFIG_PATH), 'utf8'),
    )
    expect(runtimeConfig).toEqual({
      version: 1,
      dataEndpoint: 'https://example.test/exported-data/',
    })
  })

  it('exports browser Typst settings without the local data checkout in remote mode', async () => {
    await fs.writeFile('albaz.config.yaml', `data:
  endpoint: https://example.test/blog
  localDir: ./missing
  dev: static
  preview: static
  build: remote
typst:
  render: browser
  fonts: [fonts/text.otf]
  packages: { endpoint: ./packages }
`)
    await exportSite()
    expect(JSON.parse(await fs.readFile(path.join('dist', RUNTIME_CONFIG_PATH), 'utf8'))).toEqual({
      version: 1,
      dataEndpoint: 'https://example.test/blog',
      typst: { render: 'browser', fonts: ['fonts/text.otf'], packages: { endpoint: './packages' } },
    })
  })

  it('checks local content before replacing an existing dist', async () => {
    await fs.mkdir(path.join(tempDir, 'data/@albaz'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, 'data/@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Export Gate' },
        posts: [{
          id: 'missing-post',
          route: { path: 'missing' },
          title: 'Missing',
          summary: '',
          createdAt: '2026-07-23T00:00:00.000Z',
          updatedAt: '2026-07-23T00:00:00.000Z',
          tags: [],
          content: {
            path: 'missing.md',
            mediaType: 'text/markdown',
          },
        }],
      })}\n`,
    )
    await fs.writeFile(
      path.join(tempDir, 'albaz.config.yaml'),
      'data:\n  endpoint: ./data\n  localDir: ./data\n',
    )
    await fs.mkdir(path.join(tempDir, 'dist'))
    await fs.writeFile(path.join(tempDir, 'dist/keep.txt'), 'keep')
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(exportSite()).rejects.toThrow(/content is not synchronized/)
    await expect(fs.readFile(path.join(tempDir, 'dist/keep.txt'), 'utf8'))
      .resolves.toBe('keep')
  })

  const writeTypst = async (render: 'build' | 'browser', source: string) => {
    await fs.mkdir('data/@albaz', { recursive: true })
    await fs.writeFile('data/example.typ', source)
    await fs.writeFile('data/@albaz/index.json', JSON.stringify({
      version: 1, blog: { title: 'Typst' },
      posts: [{
        id: 'sample', route: { path: 'sample' }, title: 'Sample', summary: '', tags: [],
        createdAt: '2026-07-23T00:00:00Z', updatedAt: '2026-07-23T00:00:00Z',
        content: { path: 'example.typ', mediaType: 'text/typst', revision: revisionOf(source) },
      }],
    }))
    await fs.writeFile('albaz.config.yaml', `data: { endpoint: ./data, localDir: ./data }\ntypst: { render: ${render} }\n`)
  }

  it.skipIf(! hasTypstHtml())('exports native Typst HTML and leaves dist intact if compilation fails', async () => {
    const source = '= Exported\n\n$x^2$'
    await writeTypst('build', source)
    await exportSite()
    const output = path.join('dist', typstArtifactPath('example.typ'))
    const body = await fs.readFile(output, 'utf8')
    expect(JSON.parse(body)).toMatchObject({ html: expect.stringContaining('<math'), revision: revisionOf(source) })
    await writeTypst('build', '#import "missing.typ": greeting')
    await expect(exportSite()).rejects.toThrow(/missing\.typ/)
    await expect(fs.readFile(output, 'utf8')).resolves.toBe(body)
  })

  it('leaves compilation to the browser in browser mode', async () => {
    await writeTypst('browser', '#import "missing.typ": greeting')
    await exportSite()
    expect(JSON.parse(await fs.readFile(path.join('dist', RUNTIME_CONFIG_PATH), 'utf8')).typst).toEqual({ render: 'browser' })
    await expect(fs.access(path.join('dist', typstArtifactPath('example.typ')))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

function hasTypstHtml() {
  return spawnSync('typst', ['compile', '--features', 'html', '--format', 'html', '-', '-'], { input: '= Test' }).status === 0
}
