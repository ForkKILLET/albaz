import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revisionOf } from '@albaz/admin-core'
import { createCli } from '../src/program'

describe('publish workflow', () => {
  let root: string
  let local: string
  let remote: string
  let config: string
  let output: string
  let initial: string
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
  const manifest = (text: string) => ({
    version: 1, blog: { title: 'Blog' }, posts: [{
      id: 'post-id', route: { path: 'hello' }, title: 'Hello', summary: '', tags: [],
      createdAt: '2026-07-30T00:00:00Z', updatedAt: '2026-07-30T00:00:00Z',
      content: { path: 'hello.md', mediaType: 'text/markdown', revision: revisionOf(text) },
    }],
  })
  const writePost = async (text: string) => {
    await fs.writeFile(path.join(local, 'hello.md'), text)
    await fs.writeFile(path.join(local, '@albaz/index.json'), JSON.stringify(manifest(text)))
  }
  const commit = async (text: string, message: string) => {
    await writePost(text)
    git(local, 'add', '.')
    git(local, 'commit', '-qm', message)
    return git(local, 'rev-parse', 'HEAD')
  }
  const remoteHead = () => git(remote, 'rev-parse', 'refs/heads/main')
  const run = async (...args: string[]) => {
    output = ''
    await createCli({ admin: { io: { writeOutput: text => { output += text }, writeError: () => {} } } }).parseAsync([
      'node', 'albaz', '--config', config, '--data-dir', local, '--json', 'publish', ...args,
    ])
    return JSON.parse(output)
  }
  const serve = (text: string) => vi.stubGlobal('fetch', vi.fn(async (url: URL) => String(url).endsWith('index.json') ? Response.json(manifest(text)) : new Response(text)))

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-publish-cli-'))
    local = path.join(root, 'local')
    remote = path.join(root, 'remote.git')
    config = path.join(root, 'albaz.config.json')
    await fs.mkdir(path.join(local, '@albaz'), { recursive: true })
    await fs.mkdir(remote)
    git(remote, 'init', '--bare', '-q', '-b', 'main')
    git(local, 'init', '-q', '-b', 'main')
    git(local, 'config', 'user.name', 'Albaz Test')
    git(local, 'config', 'user.email', 'test@example.test')
    git(local, 'config', 'commit.gpgsign', 'false')
    git(local, 'config', 'core.hooksPath', path.join(root, 'hooks'))
    initial = await commit('# Before\n', 'Initial')
    git(local, 'remote', 'add', 'origin', remote)
    git(local, 'push', '-qu', 'origin', 'main')
    await fs.writeFile(config, JSON.stringify({ data: { endpoint: 'https://example.test/data' }, deployment: { using: 'git' } }))
    serve('# Before\n')
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await fs.rm(root, { recursive: true, force: true })
  })

  it('requires explicit publishing configuration and previews without pushing', async () => {
    const revision = await commit('# After\n', 'Update article')
    await fs.writeFile(config, JSON.stringify({ data: { endpoint: 'https://example.test/data' } }))
    await expect(run('--dry-run')).rejects.toMatchObject({ code: 'publish_method_required' })
    const preview = await run('--using', 'git', '--dry-run')
    expect(preview).toMatchObject({ dryRun: true, plan: { revision, target: 'origin/main', commits: [{ subject: 'Update article' }] }, deployment: { state: 'pending' } })
    expect(preview.plan).not.toHaveProperty('reader')
    expect(remoteHead()).toBe(initial)
  })

  it('pushes committed data, distinguishes push from deployment and confirms an unchanged publication', async () => {
    const revision = await commit('# After\n', 'Update article')
    const published = await run()
    expect(published).toMatchObject({ state: 'published', revision, deployment: { state: 'pending' } })
    expect(remoteHead()).toBe(revision)
    serve('# After\n')
    expect(await run('--wait')).toMatchObject({ state: 'unchanged', deployment: { state: 'confirmed' } })
  })

  it('refuses unsynchronized or uncommitted modifications before push', async () => {
    await fs.writeFile(path.join(local, 'hello.md'), '# Dirty\n')
    await expect(run()).rejects.toMatchObject({ code: 'publish_content_dirty' })
    await writePost('# Dirty\n')
    await expect(run()).rejects.toMatchObject({ code: 'git_publish_dirty' })
    expect(remoteHead()).toBe(initial)
  })

  it('waits for the pushed snapshot, not later worktree changes', async () => {
    const revision = await commit('# After\n', 'Update article')
    let changedLocal = false
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
      const pushed = remoteHead() === revision
      const text = pushed ? '# After\n' : '# Before\n'
      if (pushed && ! changedLocal) {
        changedLocal = true
        await writePost('# Later edit\n')
      }
      return String(url).endsWith('index.json') ? Response.json(manifest(text)) : new Response(text)
    }))
    expect(await run('--wait', '--timeout', '2')).toMatchObject({ revision, deployment: { state: 'confirmed' } })
    expect(await fs.readFile(path.join(local, 'hello.md'), 'utf8')).toBe('# Later edit\n')
  })

  it('reports a timeout without treating the successful push as rolled back', async () => {
    const revision = await commit('# After\n', 'Update article')
    await expect(run('--wait', '--timeout', '0.05')).rejects.toMatchObject({ code: 'publish_wait_timeout', exitCode: 2 })
    expect(JSON.parse(output)).toMatchObject({ state: 'published', revision, deployment: { state: 'timeout' } })
    expect(remoteHead()).toBe(revision)
  })
})
