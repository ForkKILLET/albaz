import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revisionOf } from '@albaz/admin-core'

import { createCli } from '../src/program'
import { startProjectAdminServer } from '../src/commands/admin'

const NOW = '2026-07-23T00:00:00.000Z'

describe('flat admin commands', () => {
  let tempDir: string
  let output: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-cli-admin-'))
    output = ''
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(path.join(tempDir, '@albaz/index.json'), `${JSON.stringify({
      version: 1,
      blog: { title: 'Unified CLI' },
      posts: [{
        id: 'post-id',
        route: { path: 'post' },
        title: 'Post',
        summary: '',
        createdAt: NOW,
        updatedAt: NOW,
        tags: [],
        content: {
          path: 'content/post.md',
          mediaType: 'text/markdown',
        },
      }],
    }, null, 2)}\n`)
    await fs.writeFile(path.join(tempDir, 'content/post.md'), '# Post\n')
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const run = async (...args: string[]): Promise<Record<string, unknown>> => {
    output = ''
    await createCli({
      admin: {
        io: {
          writeOutput: text => { output += text },
          writeError: () => {},
        },
      },
    }).parseAsync([
      'node',
      'albaz',
      '--data-dir', tempDir,
      '--json',
      ...args,
    ])
    return JSON.parse(output) as Record<string, unknown>
  }

  it('registers management commands directly and a separate server entry', () => {
    const cli = createCli()
    const names = cli.commands.map(command => command.name())
    const blog = cli.commands.find(command => command.name() === 'blog')
    const post = cli.commands.find(command => command.name() === 'post')

    expect(names).toEqual(expect.arrayContaining([
      'dev',
      'build',
      'preview',
      'export',
      'status',
      'sync',
      'validate',
      'blog',
      'post',
    ]))
    expect(names).toContain('admin')
    expect(cli.commands.find(command => command.name() === 'admin')?.commands).toHaveLength(0)
    expect(names).not.toContain('snapshot')
    expect(blog?.commands.map(command => command.name())).not.toContain('show')
    expect(post?.commands.map(command => command.name())).not.toContain('list')
    expect(post?.commands.map(command => command.name())).toContain('edit')
    expect(post?.commands.map(command => command.name())).toContain('sync')
  })

  it('executes the shared post commands through albaz', async () => {
    await expect(run('post')).resolves.toMatchObject({
      manifestRevision: expect.stringMatching(/^sha256:/),
      posts: [{ id: 'post-id' }],
    })
    await expect(run('post', 'get', 'post')).resolves.toMatchObject({
      post: { id: 'post-id' },
      content: { text: '# Post\n' },
    })
  })

  it('starts the local API using project data and Git configuration, with explicit overrides', async () => {
    const config = path.join(tempDir, 'albaz.config.json')
    await fs.writeFile(config, JSON.stringify({
      data: { localDir: tempDir, endpoint: 'https://example.test/data' },
      git: { autoCommit: true },
    }))
    const service = await startProjectAdminServer({ port: 0, configFile: config, commit: false })
    try {
      const headers = { Authorization: `Bearer ${service.token}` }
      const capabilities = await fetch(service.url + '/api/v1/capabilities', { headers }).then(response => response.json())
      expect(capabilities).toMatchObject({ autoCommit: false, deployment: true })
      const snapshot = await fetch(service.url + '/api/v1/snapshot', { headers }).then(response => response.json())
      expect(snapshot).toMatchObject({ manifest: { blog: { title: 'Unified CLI' } } })
    }
    finally {
      await service.close()
    }
  })

  it('does not reuse a dev session token in normal admin mode', async () => {
    const devToken = 'a'.repeat(43)
    vi.stubEnv('ALBAZ_ADMIN_DEV_TOKEN', devToken)
    try {
      const service = await startProjectAdminServer({ port: 0, dataDir: tempDir })
      try {
        expect(service.token).not.toBe(devToken)
        const response = await fetch(service.url + '/api/v1/capabilities', {
          headers: { Authorization: `Bearer ${devToken}` },
        })
        expect(response.status).toBe(401)
      }
      finally { await service.close() }
    }
    finally { vi.unstubAllEnvs() }
  })

  it('edits only deployment in the selected YAML, rejects stale saves, and applies changes live', async () => {
    const config = path.join(tempDir, 'selected.yaml')
    const original = `# Project settings\ndata:\n  localDir: ${JSON.stringify(tempDir)} # blog files\ngit:\n  autoCommit: true\ndeployment:\n  site: https://old.example/ # public site\n`
    await fs.writeFile(config, original)
    const service = await startProjectAdminServer({ port: 0, configFile: config })
    const headers = { Authorization: `Bearer ${service.token}`, 'Content-Type': 'application/json' }
    const settingsUrl = service.url + '/api/v1/settings'
    const read = () => fetch(settingsUrl, { headers }).then(response => response.json())
    const save = (expectedRevision: string) => fetch(settingsUrl, { method: 'PATCH', headers,
      body: JSON.stringify({ expectedRevision, deployment: { using: 'git', site: 'https://new.example/' } }) })
    try {
      expect((await fetch(settingsUrl)).status).toBe(401)
      expect(await read()).toMatchObject({ writable: true, config: { deployment: { site: 'https://old.example/' } } })
      const { revision } = await read()
      await fs.appendFile(config, '\n# External change\n')
      expect((await save(revision)).status).toBe(409)
      expect(await fs.readFile(config, 'utf8')).toBe(original + '\n# External change\n')
      expect((await save((await read()).revision)).status).toBe(200)
      expect(await fs.readFile(config, 'utf8')).toContain('site: https://new.example/ # public site')
      expect(await fs.readFile(config, 'utf8')).toContain('# blog files')
      expect(await fs.readFile(config, 'utf8')).toContain('# External change')
      expect(await fetch(service.url + '/api/v1/capabilities', { headers }).then(res => res.json())).toMatchObject({
        autoCommit: true, deployment: true, deploymentUrl: 'https://new.example/',
      })
    }
    finally { await service.close() }
  })

  it('updates Typst in JSON without modifying other settings and rejects invalid font paths', async () => {
    const config = path.join(tempDir, 'selected.json')
    const original = { data: { localDir: tempDir }, git: { autoCommit: true }, typst: { render: 'build', fonts: ['fonts/Old.otf'] } }
    await fs.writeFile(config, JSON.stringify(original))
    const service = await startProjectAdminServer({ port: 0, configFile: config })
    const url = service.url + '/api/v1/settings'
    const headers = { Authorization: `Bearer ${service.token}`, 'Content-Type': 'application/json' }
    try {
      const { revision } = await fetch(url, { headers }).then(response => response.json())
      const save = (typst: unknown) => fetch(url, {
        method: 'PATCH', headers, body: JSON.stringify({ expectedRevision: revision, typst }),
      })
      expect((await save({ render: 'browser', fonts: ['../outside.otf'] })).status).toBe(400)
      expect(JSON.parse(await fs.readFile(config, 'utf8'))).toEqual(original)
      const response = await save({ render: 'browser' })
      expect(response.status).toBe(200)
      const expected = { ...original, typst: { render: 'browser' } }
      expect(await response.json()).toMatchObject({ config: expected })
      expect(JSON.parse(await fs.readFile(config, 'utf8'))).toEqual(expected)
    }
    finally { await service.close() }
  })

  it('compares deployed data, supports field selection and downloads the diff', async () => {
    const local = JSON.parse(await fs.readFile(path.join(tempDir, '@albaz/index.json'), 'utf8'))
    const remote = { ...local, posts: [{ ...local.posts[0], content: { ...local.posts[0].content, revision: revisionOf('# Old\n') } }] }
    const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('index.json') ? Response.json(remote) : new Response('# Old\n'))
    vi.stubGlobal('fetch', fetcher)
    try {
      const config = path.join(tempDir, 'albaz.config.json')
      await fs.writeFile(config, JSON.stringify({ data: { endpoint: 'https://example.test/data' } }))
      await run('post')
      expect(fetcher).not.toHaveBeenCalled()
      const result = await run('--config', config, '-D', tempDir, 'post', '-d', '--changed', '--fields', 'title,deployment')
      expect(result.posts).toEqual([{ title: 'Post', deployment: expect.objectContaining({ state: 'changed', differences: ['content.revision'] }) }])
      expect(fetcher).toHaveBeenCalledTimes(1)
      const diff = await run('--config', config, 'post', 'diff', 'post')
      expect(diff.diff).toEqual(expect.stringContaining('-# Old\n+# Post'))
      const status = await run('--config', config, 'status', '-d', '--verify')
      expect(status.deployment).toMatchObject({ counts: { changed: 1 } })
    }
    finally { vi.unstubAllGlobals() }
  })

  it('uses the project Git auto-commit preference with an explicit opt-out', async () => {
    const git = (...args: string[]) => execFileSync('git', ['-C', tempDir, ...args], { encoding: 'utf8' }).trimEnd()
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Albaz Test')
    git('config', 'user.email', 'test@example.test')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', path.join(tempDir, '.git/hooks'))
    const config = path.join(tempDir, 'albaz.config.json')
    await fs.writeFile(config, JSON.stringify({ git: { autoCommit: true } }))
    git('add', '.')
    git('commit', '-qm', 'Initial')
    const result = await run('--config', config, 'blog', 'set', 'title', 'Committed')
    expect(result.gitCommit).toMatchObject({ state: 'committed', paths: ['@albaz/index.json'] })
    const head = git('rev-parse', 'HEAD')
    await run('--config', config, 'blog', 'set', 'title', 'Local', '--no-commit')
    expect(git('rev-parse', 'HEAD')).toBe(head)
  })

  it('shows resource overviews without a subcommand', async () => {
    await expect(run('blog')).resolves.toMatchObject({
      blog: { title: 'Unified CLI' },
      posts: { count: 1, lastUpdatedAt: NOW },
      manifestRevision: expect.stringMatching(/^sha256:/),
    })
    await expect(run('post')).resolves.toMatchObject({
      posts: [{ id: 'post-id' }],
      manifestRevision: expect.stringMatching(/^sha256:/),
    })
  })

  it('uses the shared human-readable output by default', async () => {
    output = ''
    await createCli({
      admin: {
        io: {
          writeOutput: text => { output += text },
          writeError: () => {},
        },
      },
    }).parseAsync([
      'node',
      'albaz',
      '--data-dir', tempDir,
      'post',
    ])

    expect(output).toMatch(/^Posts: 1\nManifest revision: sha256:/)
    expect(output).toContain('Route: post')
    expect(output).not.toContain('ID:')
    expect(output).not.toMatch(/^\s*\{/)
  })

  it('uses data.localDir from an explicitly selected project config', async () => {
    const configPath = path.join(tempDir, 'custom.config.yaml')
    await fs.writeFile(configPath, [
      'data:',
      '  endpoint: /data',
      `  localDir: ${JSON.stringify(tempDir)}`,
    ].join('\n'))
    output = ''

    await createCli({
      admin: {
        io: {
          writeOutput: text => { output += text },
          writeError: () => {},
        },
      },
    }).parseAsync([
      'node',
      'albaz',
      '--config', configPath,
      '--json',
      'blog',
    ])

    expect(JSON.parse(output)).toMatchObject({
      blog: { title: 'Unified CLI' },
    })
  })

  it('discovers project config in the current working directory', async () => {
    await fs.writeFile(path.join(tempDir, 'albaz.config.yaml'), [
      'data:',
      '  endpoint: /data',
      `  localDir: ${JSON.stringify(tempDir)}`,
    ].join('\n'))
    const originalCwd = process.cwd()
    output = ''

    try {
      process.chdir(tempDir)
      await createCli({
        admin: {
          io: {
            writeOutput: text => { output += text },
            writeError: () => {},
          },
        },
      }).parseAsync([
        'node',
        'albaz',
        '--json',
        'blog',
      ])
    }
    finally {
      process.chdir(originalCwd)
    }

    expect(JSON.parse(output)).toMatchObject({
      blog: { title: 'Unified CLI' },
    })
  })

  it('executes a shared mutation through albaz', async () => {
    const result = await run(
      'blog',
      'set',
      'title',
      'Renamed',
    )

    expect(result.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    await expect(run('blog')).resolves.toMatchObject({
      blog: { title: 'Renamed' },
    })
  })
})
