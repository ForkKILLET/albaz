import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revisionOf } from '@albaz/admin-core'
import { ManifestV1 } from '@albaz/schema'
import { startAdminServer } from '../src'
import type { AdminServer, StartAdminServerOptions } from '../src'
import { version as serverVersion } from '../package.json'

const now = '2026-07-30T00:00:00Z'
const id = 'old/post-id'
const postPath = `/posts/${encodeURIComponent(id)}`
const original = '# Hello\n'
const other = '[Hello](hello.md)\n'

describe('local admin HTTP API', () => {
  let root: string
  let data: string
  let service: AdminServer
  let remoteServer: http.Server | undefined
  const manifest = {
    version: 1, blog: { title: 'Blog' }, posts: [
      { id, route: { path: 'hello' }, title: 'Hello', summary: '', tags: [], createdAt: now, updatedAt: now, content: { path: 'notes/hello.md', mediaType: 'text/markdown', revision: revisionOf(original) } },
      { id: 'other-id', route: { path: 'other' }, title: 'Other', summary: '', tags: [], createdAt: now, updatedAt: now, content: { path: 'notes/other.md', mediaType: 'text/markdown', revision: revisionOf(other) } },
    ],
  }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
  const start = async (options: Partial<StartAdminServerOptions> = {}) => {
    if (service) await service.close()
    service = await startAdminServer({ dataDir: data, draftDirectory: path.join(root, 'drafts'), port: 0, ...options })
  }
  const request = async (route: string, method = 'GET', body?: unknown, headers?: Record<string, string>) => {
    const response = await fetch(service.url + '/api/v1' + route, {
      method,
      headers: { Authorization: `Bearer ${service.token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, headers: response.headers, body: await response.json() }
  }
  const snapshot = async () => (await request('/snapshot')).body
  const initGit = () => {
    git(data, 'init', '-q', '-b', 'main')
    git(data, 'config', 'user.name', 'Albaz Test')
    git(data, 'config', 'user.email', 'test@example.test')
    git(data, 'config', 'commit.gpgsign', 'false')
    git(data, 'config', 'core.hooksPath', path.join(root, 'hooks'))
    git(data, 'add', '.')
    git(data, 'commit', '-qm', 'Initial blog')
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-server-'))
    data = path.join(root, 'data')
    await fs.mkdir(path.join(data, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(data, 'notes'))
    await fs.writeFile(path.join(data, '@albaz/index.json'), JSON.stringify(manifest))
    await fs.writeFile(path.join(data, 'notes/hello.md'), original)
    await fs.writeFile(path.join(data, 'notes/other.md'), other)
    await start()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await service?.close()
    if (remoteServer) {
      await new Promise<void>((resolve, reject) => remoteServer!.close(error => error ? reject(error) : resolve()))
      remoteServer = undefined
    }
    await fs.rm(root, { recursive: true, force: true })
  })

  it('requires the session token and rejects requests from another origin or host', async () => {
    expect(service.server.address()).toMatchObject({ address: '127.0.0.1' })
    expect(new URL(service.url).hostname).toBe('localhost')
    const unauthorized = await request('/snapshot', 'GET', undefined, { Authorization: '' })
    expect(unauthorized).toMatchObject({ status: 401, body: { error: { code: 'unauthorized' } } })
    expect(unauthorized.headers.get('cache-control')).toBe('no-store')
    expect((await request('/snapshot', 'GET', undefined, { Origin: 'https://example.test' })).status).toBe(403)
    const wrongHost = await new Promise<number | undefined>((resolve, reject) => {
      http.get(service.url + '/api/v1/snapshot', { headers: { Host: 'example.test', Authorization: `Bearer ${service.token}` } }, response => {
        response.resume()
        resolve(response.statusCode)
      }).on('error', reject)
    })
    expect(wrongHost).toBe(403)
    const ipv4Url = new URL('/api/v1/snapshot', service.url)
    ipv4Url.hostname = '127.0.0.1'
    expect((await fetch(ipv4Url, { headers: { Authorization: `Bearer ${service.token}` } })).status).toBe(403)
    expect((await request('/snapshot', 'GET', undefined, { Origin: ipv4Url.origin })).status).toBe(403)
    expect(await request('/snapshot', 'GET', undefined, { Origin: service.url })).toMatchObject({ status: 200, body: { manifest } })
    expect((await request('/capabilities')).body).toEqual({ workspaceId: expect.any(String), serverVersion, git: false, autoCommit: false, deployment: false, publish: false })
    expect((await request('/deployment')).body.error.code).toBe('deployment_not_configured')
  })

  it('persists private drafts across restarts and rejects stale edits and deletion', async () => {
    const route = '/draft?' + new URLSearchParams({ kind: 'post', id })
    const draft = {
      draft: { title: '', summary: '', tags: [], routePath: 'unfinished/', contentPath: 'notes/hello.md', mediaType: 'text/markdown', text: '# Draft' },
      tag: '', contentPathEdited: false,
    }
    expect((await request(route, 'PUT', { expected: null, value: draft }, { Authorization: '' })).status).toBe(401)
    const saved = await request(route, 'PUT', { expected: null, value: draft })
    expect(saved).toMatchObject({ status: 200, body: { value: draft, revision: expect.any(String), id: expect.any(String) } })
    await start()
    expect((await request('/drafts')).body).toEqual([{ kind: 'post', id }])
    expect((await request(route)).body).toEqual(saved.body)
    expect((await request(route, 'PUT', { expected: null, value: draft })).status).toBe(409)
    const updated = await request(route, 'PUT', { expected: saved.body.revision, value: { ...draft, tag: 'another' } })
    expect(updated.body).toMatchObject({ id: saved.body.id, value: { tag: 'another' } })
    expect(updated.body.revision).not.toBe(saved.body.revision)
    expect((await request(route, 'PUT', { expected: saved.body.revision, value: null })).status).toBe(409)
    expect((await request(route, 'PUT', { expected: updated.body.revision, value: null })).body).toBeNull()
    expect((await request('/drafts')).body).toEqual([])
    expect(await fs.readFile(path.join(data, 'notes/hello.md'), 'utf8')).toBe(original)
    expect((await snapshot()).manifest).toEqual(manifest)
  })

  it('rejects draft storage inside the served data even through a symlink', async () => {
    const alias = path.join(root, 'alias')
    await fs.symlink(data, alias, 'dir')
    await start({ draftDirectory: path.join(alias, 'drafts') })
    expect((await request('/drafts')).body.error.message).toContain('outside the blog data directory')
  })

  it('serves the frontend on the same origin while keeping API authentication', async () => {
    let closed = false
    await start({
      createFrontend: async () => ({
        middleware: (_request, response) => {
          response.setHeader('Content-Type', 'text/html')
          response.end('<h1>Albaz Admin</h1>')
        },
        close: async () => { closed = true },
      }),
    })
    const page = await fetch(service.url)
    expect(await page.text()).toBe('<h1>Albaz Admin</h1>')
    expect(page.headers.get('content-type')).toBe('text/html')
    expect((await fetch(service.url + '/api/v1/snapshot')).status).toBe(401)
    expect((await request('/snapshot')).status).toBe(200)
    expect((await request('/unknown')).status).toBe(404)
    await service.close()
    expect(closed).toBe(true)
  })

  it('serves only authenticated preview images inside the data root', async () => {
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ2sAAAAASUVORK5CYII=', 'base64')
    await fs.writeFile(path.join(data, 'notes', '图 one.PNG'), image)
    await fs.writeFile(path.join(root, 'outside.png'), image)
    await fs.symlink(path.join(root, 'outside.png'), path.join(data, 'notes', 'outside.png'))
    await fs.symlink(path.join(data, '@albaz', 'index.json'), path.join(data, 'notes', 'not-an-image.png'))
    const preview = (file: string) => '/preview/image?' + new URLSearchParams({ path: file })
    const route = preview('notes/图 one.PNG')
    expect((await request(route, 'GET', undefined, { Authorization: '' })).status).toBe(401)
    const response = await fetch(service.url + '/api/v1' + route, { headers: { Authorization: `Bearer ${service.token}` } })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(image)
    for (const [file, mime] of [['notes/logo.SVG', 'image/svg+xml'], ['notes/favicon.ico', 'image/x-icon']]) {
      await fs.writeFile(path.join(data, file), image)
      expect((await request(preview(file))).status).toBe(404)
      const url = service.url + '/api/v1' + preview(file) + '&purpose=favicon'
      const icon = await fetch(url, { headers: { Authorization: `Bearer ${service.token}` } })
      expect(icon.headers.get('content-type')).toBe(mime)
      expect(icon.headers.get('content-security-policy')).toContain('sandbox')
    }
    for (const file of ['../outside.png', 'notes/outside.png', 'notes/not-an-image.png', 'notes/hello.md', '.git/secret.png', 'notes/missing.png']) {
      expect((await request(preview(file))).status).toBe(404)
      expect((await request(preview(file) + '&purpose=favicon')).status).toBe(404)
    }
  })

  it('imports an unindexed file without rewriting it and rejects stale source revisions', async () => {
    const file = 'notes/本地.TYP'
    const source = path.join(data, file)
    await fs.writeFile(source, '= First\r\n')
    await fs.writeFile(path.join(data, 'page.htm'), '<p>HTML</p>')
    await fs.writeFile(path.join(data, 'notes/other.markdown'), '# Markdown')
    await fs.writeFile(path.join(data, 'notes/skip.txt'), 'Plain text')
    await fs.writeFile(path.join(data, '@albaz/internal.md'), '# Internal')
    await fs.writeFile(path.join(root, 'outside.md'), '# Outside')
    await fs.symlink(path.join(root, 'outside.md'), path.join(data, 'link.md'))
    const details = (file: string) => '/imports?' + new URLSearchParams({ path: file })
    expect((await request('/imports', 'GET', undefined, { Authorization: '' })).status).toBe(401)
    expect((await request('/imports')).body).toEqual(expect.arrayContaining([
      { path: file, mediaType: 'text/typst' }, { path: 'page.htm', mediaType: 'text/html' },
      { path: 'notes/other.markdown', mediaType: 'text/markdown' },
    ]))
    expect((await request('/imports')).body).toHaveLength(3)
    expect((await request(details('../outside.md'))).status).toBe(400)
    expect((await request(details('link.md'))).status).toBe(422)
    expect((await request(details('notes/hello.md'))).status).toBe(422)
    const { body: preview } = await request(details(file))
    const command = { title: 'Local', summary: '', tags: [], routePath: file, contentPath: file,
      expectedManifestRevision: preview.manifestRevision, expectedContentRevision: preview.revision }
    await fs.writeFile(source, '= Updated\r\n')
    expect(await request('/imports', 'POST', command)).toMatchObject({
      status: 409, body: { error: { code: 'revision_conflict', details: { resource: 'content' } } },
    })
    expect((await snapshot()).manifest).toEqual(manifest)
    const latest = (await request(details(file))).body
    const before = await fs.stat(source)
    const imported = await request('/imports', 'POST', { ...command, expectedContentRevision: latest.revision })
    expect(imported).toMatchObject({ status: 200, body: { id: expect.any(String), changes: [{ path: '@albaz/index.json', kind: 'modified' }] } })
    expect((await request(`/posts/${imported.body.id}`)).body).toMatchObject({
      post: { route: { path: file }, content: { path: file, mediaType: 'text/typst', revision: latest.revision } },
      content: { text: '= Updated\r\n' },
    })
    expect(await fs.stat(source)).toMatchObject({ ino: before.ino, mtimeMs: before.mtimeMs })
    expect((await request('/imports')).body).toHaveLength(2)
  })

  it('applies Git allowlists to import candidates even when files are tracked', async () => {
    git(root, 'init', '-q', '-b', 'main')
    await fs.writeFile(path.join(root, '.gitignore'), '/*\n!/data/\n/data/*\n!/data/notes/\n!/data/open.md\n/data/closed/\n!/data/closed/child.md\n')
    await fs.writeFile(path.join(data, 'notes/.gitignore'), '*.md\n!keep.md\n')
    await fs.mkdir(path.join(data, 'notes/.private'))
    await fs.mkdir(path.join(data, 'closed'))
    const files = ['root ignored.md', 'open.md', 'closed/child.md', 'notes/忽略.md', 'notes/keep.md', 'notes/tracked.md', 'notes/.private/source.md', '@albaz/internal.md']
    for (const file of files) await fs.writeFile(path.join(data, file), '# Source')
    await fs.symlink('notes/keep.md', path.join(data, 'link.md'))
    git(root, 'add', '-f', '--', 'data/notes/tracked.md')
    const entry = (path: string) => ({ path, mediaType: 'text/markdown' })
    expect(await request('/imports')).toMatchObject({ status: 200, body: [entry('notes/keep.md'), entry('open.md')] })
    expect(await request('/imports?includeIgnored=true')).toMatchObject({
      status: 200, body: expect.arrayContaining([
        entry('notes/keep.md'), entry('open.md'),
        { ...entry('closed/child.md'), gitIgnored: true }, { ...entry('notes/tracked.md'), gitIgnored: true },
        { ...entry('root ignored.md'), gitIgnored: true }, { ...entry('notes/忽略.md'), gitIgnored: true },
      ]),
    })
    expect((await request('/imports?includeIgnored=true')).body).toHaveLength(6)
    expect((await request('/imports?' + new URLSearchParams({ path: 'notes/忽略.md' }))).status).toBe(200)
  })

  it('serves Typst resources as authenticated bytes without exposing hidden or outside paths', async () => {
    const saved = Buffer.from([0, 128, 255])
    await fs.writeFile(path.join(data, 'notes/font.bin'), saved)
    await fs.writeFile(path.join(data, 'notes/.private.typ'), 'Private')
    await fs.writeFile(path.join(root, 'outside.typ'), 'Outside')
    await fs.symlink(path.join(root, 'outside.typ'), path.join(data, 'notes/link.typ'))
    const resource = (file: string) => '/preview/typst-resource?' + new URLSearchParams({ path: file })
    const url = service.url + '/api/v1' + resource('notes/font.bin')
    expect((await fetch(url)).status).toBe(401)
    const response = await fetch(url, { headers: { Authorization: `Bearer ${service.token}` } })
    expect(response.headers.get('content-type')).toBe('application/octet-stream')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(saved)
    for (const file of ['../outside.typ', 'notes/link.typ', 'notes/.private.typ', '@albaz/index.json']) {
      expect((await request(resource(file))).status).toBe(404)
    }
  })

  it('scans Markdown images and reports missing declared dependencies without changing the body revision', async () => {
    const result = await request('/dependencies/scan', 'POST', {
      path: 'notes/hello.md', mediaType: 'text/markdown',
      text: '![cover](../images/cover%20one.png)\n![diagram][ref]\n[article](other.md)\n![remote](https://example.test/a.png)\n\n[ref]: ./diagram.svg',
    })
    expect(result).toMatchObject({ status: 200, body: { paths: ['images/cover one.png', 'notes/diagram.svg'] } })
    const dependencies = [{ path: 'images/cover one.png', source: 'auto' }, { path: 'manual.bib', source: 'manual' }]
    const update = await request(postPath, 'PATCH', { expected: { manifestRevision: (await snapshot()).revision }, patch: { dependencies } })
    expect(update.status).toBe(200)
    expect((await request(postPath)).body.post.content).toMatchObject({ dependencies, revision: revisionOf(original) })
    expect(await request('/validate')).toMatchObject({ status: 200, body: { issues: expect.arrayContaining([
      expect.objectContaining({ code: 'content_dependency_unavailable', path: 'manual.bib', postId: id }),
    ]) } })
    expect(await fs.readFile(path.join(data, 'notes/hello.md'), 'utf8')).toBe(original)
  })

  it.skipIf(spawnSync('typst', ['--version']).status !== 0)('collects external Typst packages separately from data files', async () => {
    const registry = path.join(root, 'packages')
    vi.stubEnv('TYPST_PACKAGE_PATH', registry)
    for (const name of ['parent', 'child']) {
      const dir = path.join(registry, 'preview', name, '1.0.0')
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(path.join(dir, 'typst.toml'), `[package]\nname = "${name}"\nversion = "1.0.0"\nentrypoint = "lib.typ"`)
      await fs.writeFile(path.join(dir, 'lib.typ'), name === 'parent' ? '#import "@preview/child:1.0.0": greeting' : '#let greeting = [Hello]')
    }
    const content = { path: 'notes/demo.typ', mediaType: 'text/typst', text: '#import "@preview/parent:1.0.0": greeting\n#greeting' }
    const scan = await request('/dependencies/scan', 'POST', content)
    const packages = ['@preview/child:1.0.0', '@preview/parent:1.0.0']
    expect(scan.body).toEqual({ paths: [], packages })
    const create = await request('/posts', 'POST', { expectedManifestRevision: (await snapshot()).revision, title: 'Demo',
      summary: '', tags: [], routePath: 'demo', content, typstPackages: packages })
    const file = '/posts/' + create.body.id
    const saved = (await request(file)).body
    expect(saved.post.content.typst).toEqual({ packages })
    expect(saved.post.content.dependencies).toBeUndefined()
    const update = (typstPackages: string[]) => request(file, 'PATCH', { expected: { manifestRevision: saved.manifestRevision }, patch: { typstPackages } })
    expect((await update(['@preview/../a:1.0.0'])).status).toBe(400)
    expect((await update([])).status).toBe(200)
    expect((await request(file)).body.post.content.typst).toBeUndefined()
  })

  it.skipIf(spawnSync('typst', ['--version']).status !== 0)('scans actual Typst reads from an unsaved draft, including transitive imports', { timeout: 15_000 }, async () => {
    await fs.writeFile(path.join(data, 'notes/format.typ'), '#import "style.typ": color\n#let accent = color')
    await fs.writeFile(path.join(data, 'notes/style.typ'), '#let color = blue')
    await fs.writeFile(path.join(data, 'notes/picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
    const file = 'notes/new/draft.typ'
    const result = await request('/dependencies/scan', 'POST', { path: file, mediaType: 'text/typst',
      text: '#import "../format.typ": accent\n#text(accent)[Demo]\n#image("../picture.svg")' })
    expect(result).toMatchObject({ status: 200, body: { paths: ['notes/format.typ', 'notes/picture.svg', 'notes/style.typ'] } })
    expect((await request('/dependencies/scan', 'POST', { path: file, mediaType: 'text/typst', text: '#include "missing.typ"' })).status).toBe(422)
    await expect(fs.access(path.join(data, file))).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await snapshot()).manifest).toEqual(manifest)
  })

  it('includes an imported untracked file in an optional Git commit', async () => {
    initGit()
    const file = 'notes/existing.html'
    const text = '<p>Existing</p>'
    await fs.writeFile(path.join(data, file), text)
    const { body: preview } = await request('/imports?' + new URLSearchParams({ path: file }))
    const result = await request('/imports', 'POST', {
      title: 'Existing', summary: '', tags: [], routePath: 'existing.html', contentPath: file, commit: true,
      expectedManifestRevision: preview.manifestRevision, expectedContentRevision: preview.revision,
    })
    expect(result).toMatchObject({ status: 200, body: { gitCommit: { state: 'committed', message: 'albaz: import existing.html' } } })
    expect(git(data, 'show', `HEAD:${file}`)).toBe(text)
    expect(git(data, 'status', '--porcelain')).toBe('')
  })

  it.skipIf(spawnSync('typst', ['compile', '--features', 'html', '--format', 'html', '-', '-'], { input: '= Test' }).status !== 0)('previews an unsaved Typst draft with local imports without modifying blog files', async () => {
    await fs.writeFile(path.join(data, 'notes/format.typ'), '#let greeting = [Hello from Typst]')
    const file = 'notes/new/draft.typ'
    const route = '/preview/typst'
    const draft = { path: file, text: '#import "../format.typ": greeting\n#greeting\n\n$x^2$' }
    expect((await request(route, 'POST', draft, { Authorization: '' })).status).toBe(401)
    const response = await request(route, 'POST', draft)
    expect(response).toMatchObject({ status: 200, body: { html: expect.stringContaining('Hello from Typst'), dependencies: ['notes/format.typ'] } })
    expect(response.body.html).toContain('<math')
    await expect(fs.access(path.join(data, file))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await fs.readFile(path.join(data, '@albaz/index.json'), 'utf8')).toBe(JSON.stringify(manifest))
    expect(await request(route, 'POST', { ...draft, text: '#import "missing.typ": x' }))
      .toMatchObject({ status: 422, body: { error: { code: 'typst_compile_failed', message: expect.stringContaining('missing.typ') } } })
  })

  it('persists only a hashed browser credential, rejects cross-origin use, and expires it', async () => {
    const directory = path.join(root, 'sessions')
    await start({ rememberSessions: { directory, project: 'fixture' } })
    expect((await request('/session', 'POST', undefined, { Authorization: '' })).status).toBe(401)
    expect((await request('/session', 'POST', undefined, { Origin: 'http://localhost:1800' })).status).toBe(403)
    const paired = await request('/session', 'POST')
    expect(paired.status).toBe(200)
    const { token } = paired.body
    const headers = { Authorization: `Bearer ${token}` }
    const [file] = await fs.readdir(directory)
    expect(file).not.toContain(token)
    expect(await fs.readFile(path.join(directory, file), 'utf8')).toBe(String(paired.body.expiresAt))
    if (process.platform !== 'win32') {
      expect((await fs.stat(directory)).mode & 0o777).toBe(0o700)
      expect((await fs.stat(path.join(directory, file))).mode & 0o777).toBe(0o600)
    }
    expect((await request('/snapshot', 'GET', undefined, headers)).status).toBe(200)
    expect((await request('/session', 'POST', undefined, headers)).status).toBe(403)
    await fs.writeFile(path.join(directory, file), '0')
    expect((await request('/snapshot', 'GET', undefined, headers)).status).toBe(401)
    expect(await fs.readdir(directory)).toEqual([])
  })

  it('reads snapshots and performs blog/post mutations using stable IDs and revisions', async () => {
    const initial = await snapshot()
    const blog = await request('/blog', 'PATCH', { expectedManifestRevision: initial.revision, title: 'New title', footer: { html: '<p>Footer</p>' } })
    expect(blog.status).toBe(200)
    const stale = await request('/blog', 'PATCH', { expectedManifestRevision: initial.revision, title: 'Stale' })
    expect(stale).toMatchObject({ status: 409, body: { error: { code: 'revision_conflict', details: { expectedRevision: initial.revision, actualRevision: blog.body.manifestRevision } } } })
    const post = (await request(postPath)).body
    expect(post).toMatchObject({ post: { id }, content: { text: original } })
    const update = await request(postPath, 'PATCH', { expected: { manifestRevision: post.manifestRevision, contentRevision: post.content.revision }, patch: { title: 'Renamed', routePath: 'renamed', content: { text: 'Edited' } } })
    expect(update).toMatchObject({ status: 200, body: { contentRevision: revisionOf('Edited') } })
    expect((await request(postPath)).body.post).toMatchObject({ id, title: 'Renamed', route: { path: 'renamed' } })
    expect((await request('/posts/renamed')).status).toBe(404)
    const create = await request('/posts', 'POST', { expectedManifestRevision: update.body.manifestRevision, title: 'New', summary: '', tags: ['tag'], routePath: 'new', content: { path: 'new/folder/article.md', mediaType: 'text/markdown', text: 'New article' } })
    expect(create.status).toBe(200)
    const remove = await request(`/posts/${create.body.id}`, 'DELETE', { expectedManifestRevision: create.body.manifestRevision })
    expect(remove).toMatchObject({ status: 200, body: { retainedContentPath: 'new/folder/article.md' } })
    expect(await fs.readFile(path.join(data, 'new/folder/article.md'), 'utf8')).toBe('New article')
    expect((await request('/validate')).body.valid).toBe(true)
  })

  it('rejects malformed commands without mutating data', async () => {
    const before = await snapshot()
    expect(await request('/blog', 'PATCH', { expectedManifestRevision: before.revision, extra: true })).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } })
    expect(await request('/blog', 'PATCH', { expectedManifestRevision: before.revision }, { 'Content-Type': 'text/plain' })).toMatchObject({ status: 415, body: { error: { code: 'json_required' } } })
    const malformed = await fetch(service.url + '/api/v1/blog', { method: 'PATCH', headers: { Authorization: `Bearer ${service.token}`, 'Content-Type': 'application/json' }, body: '{' })
    expect(malformed.status).toBe(400)
    expect((await request('/blog', 'PATCH', { expectedManifestRevision: before.revision, title: 'x'.repeat(4 * 1024 * 1024) })).status).toBe(413)
    expect(await snapshot()).toEqual(before)
  })

  it('detects external edits, syncs and executes a reviewed content move', async () => {
    const before = await snapshot()
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Changed\n')
    expect((await request('/status')).body).toMatchObject({ clean: false, posts: [{ id, state: 'modified' }, { state: 'clean' }] })
    const sync = await request('/sync', 'POST', { expectedManifestRevision: before.revision, ids: [id] })
    expect(sync).toMatchObject({ status: 200, body: { posts: [{ id, state: 'updated' }] } })
    const first = (await request(postPath + '/move/plan', 'POST', { destinationPath: 'moved/hello.md' })).body
    const expectation = { destinationPath: first.destinationPath, manifestRevision: first.manifestRevision, contentRevisions: first.contentRevisions }
    expect(first.affectedPosts).toContainEqual(expect.objectContaining({ id: 'other-id', after: '[Hello](../moved/hello.md)\n' }))
    await fs.writeFile(path.join(data, 'notes/other.md'), other + '\n')
    expect((await request(postPath + '/move', 'POST', expectation)).status).toBeGreaterThanOrEqual(400)
    await fs.writeFile(path.join(data, 'notes/other.md'), other)
    expect((await request(postPath + '/move', 'POST', expectation)).status).toBe(200)
    expect(await fs.readFile(path.join(data, 'moved/hello.md'), 'utf8')).toBe('# Changed\n')
    expect(await fs.readFile(path.join(data, 'notes/other.md'), 'utf8')).toBe('[Hello](../moved/hello.md)\n')
  })

  it('commits settings and the local icon independently of saved and staged article edits', { timeout: 15_000 }, async () => {
    initGit()
    const index = '@albaz/index.json'
    const patch = async (body: Record<string, unknown>) => request('/blog', 'PATCH', {
      expectedManifestRevision: (await snapshot()).revision, commit: true, ...body,
    })
    await request(postPath, 'PATCH', { expected: { manifestRevision: (await snapshot()).revision }, patch: { title: 'Staged' } })
    git(data, 'add', index)
    await request(postPath, 'PATCH', { expected: { manifestRevision: (await snapshot()).revision }, patch: { title: 'Local' } })
    const icon = 'notes/图 标.svg'
    await fs.writeFile(path.join(data, icon), 'one')
    const plan = (await request('/git/commit/plan?type=blog&favicon=' + encodeURIComponent(icon))).body
    expect(plan).toMatchObject({ settingsChanged: false, faviconChanged: true })
    expect(await patch({ title: 'New', favicon: icon, expectedCommitRevision: plan.revision })).toMatchObject({
      status: 200, body: { gitCommit: { message: 'albaz: update blog settings', paths: [index, icon] } },
    })
    expect(JSON.parse(git(data, 'show', 'HEAD:' + index))).toMatchObject({ blog: { title: 'New', favicon: icon }, posts: manifest.posts })
    expect(JSON.parse(git(data, 'show', ':' + index)).posts[0].title).toBe('Staged')
    expect((await snapshot()).manifest.posts[0].title).toBe('Local')
    await fs.writeFile(path.join(data, icon), 'two')
    const pending = (await request('/git/commit/plan?type=blog')).body
    expect(pending).toMatchObject({ settingsChanged: false, faviconChanged: true })
    const global = (await request('/git/commit/plan')).body
    expect(global.files).toContainEqual(expect.objectContaining({ path: icon }))
    await fs.writeFile(path.join(data, icon), 'three')
    expect(await patch({ expectedCommitRevision: pending.revision })).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    expect(await patch({})).toMatchObject({ body: { gitCommit: { message: 'albaz: update blog favicon', paths: [icon] } } })
    expect(git(data, 'show', 'HEAD:' + icon)).toBe('three')
    expect(await patch({ commit: false, favicon: '/site.ico' })).toMatchObject({ status: 200 })
    expect((await request('/git/commit/plan?type=blog')).body).toMatchObject({ settingsChanged: true, faviconChanged: false })
    expect(await patch({})).toMatchObject({ body: { gitCommit: { paths: [index] } } })
    expect(git(data, 'show', 'HEAD:' + icon)).toBe('three')
  })

  it('handles partially staged blog settings and icon independently', async () => {
    initGit()
    const icon = 'logo.svg'
    const index = '@albaz/index.json'
    const patch = async (title: string) => request('/blog', 'PATCH', { expectedManifestRevision: (await snapshot()).revision, title, favicon: icon })
    await patch('Staged')
    await fs.writeFile(path.join(data, icon), 'staged')
    git(data, 'add', index, icon)
    await patch('Saved')
    await fs.writeFile(path.join(data, icon), 'saved')
    const plan = async () => (await request('/git/commit/plan?type=blog')).body
    const reviewed = await plan()
    expect(reviewed).toMatchObject({ settingsStaging: { state: 'partial' }, faviconStaging: { state: 'partial' } })
    const commit = (versions: object[]) => request('/git/commit?type=blog', 'POST', { expectedRevision: reviewed.revision, versions })
    expect((await commit([])).body.error.code).toBe('git_version_required')
    expect((await commit([{ path: icon, version: 'staged' }, { path: index, version: 'worktree' }])).status).toBe(200)
    expect(JSON.parse(git(data, 'show', 'HEAD:' + index)).blog.title).toBe('Saved')
    expect(git(data, 'show', 'HEAD:' + icon)).toBe('staged')
    expect(git(data, 'diff', '--name-only')).toBe(icon)
    git(data, 'add', icon)
    expect((await plan()).faviconStaging).toEqual({ state: 'staged' })
    const queued = await request('/git/commit?type=asset&path=logo.svg', 'POST', { expectedRevision: (await plan()).revision })
    expect(queued.status).toBe(200)
    expect(git(data, 'show', 'HEAD:' + icon)).toBe('saved')
  })

  it('commits only the reviewed icon without saving its path or including staged settings', async () => {
    initGit()
    const index = '@albaz/index.json'
    await request('/blog', 'PATCH', { expectedManifestRevision: (await snapshot()).revision, title: 'Staged' })
    git(data, 'add', index)
    const staged = git(data, 'show', ':' + index)
    const current = await snapshot()
    const favicon = 'new.svg'
    const file = path.join(data, favicon)
    const plan = async () => (await request('/git/commit/plan?type=blog&favicon=' + favicon)).body
    const commit = (expectedRevision: string) => request('/git/commit?type=asset&path=' + favicon, 'POST', { expectedRevision, message: 'New icon' })
    await fs.writeFile(file, 'one')
    const reviewed = await plan()
    await fs.writeFile(file, 'two')
    expect(await commit(reviewed.revision)).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    expect(await commit((await plan()).revision)).toMatchObject({ status: 200, body: { message: 'New icon', paths: [favicon] } })
    expect(git(data, 'diff', '--name-only', 'HEAD^', 'HEAD')).toBe(favicon)
    expect(git(data, 'show', ':' + index)).toBe(staged)
    expect(await snapshot()).toEqual(current)
    expect(await plan()).toMatchObject({ settingsChanged: true, faviconChanged: false })
  })

  it('suggests the same message for the same favicon across commit scopes', async () => {
    initGit()
    const icon = 'logo.svg'
    const patch = async (favicon?: string) => request('/blog', 'PATCH', {
      expectedManifestRevision: (await snapshot()).revision, favicon, commit: true,
    })
    await fs.writeFile(path.join(data, icon), 'first')
    expect((await patch(icon)).body.gitCommit.message).toBe('albaz: update blog settings')
    await fs.writeFile(path.join(data, icon), 'second')
    expect((await request('/git/commit/plan')).body.message).toBe('albaz: update blog favicon')
    expect((await patch()).body.gitCommit.message).toBe('albaz: update blog favicon')
  })

  it('allows saving locally when Git cannot include the favicon', async () => {
    initGit()
    const expectedManifestRevision = (await snapshot()).revision
    const patch = (favicon: string, commit = true) => request('/blog', 'PATCH', { expectedManifestRevision, favicon, commit })
    await fs.writeFile(path.join(data, '.gitignore'), 'ignored.png\n')
    await fs.writeFile(path.join(data, 'ignored.png'), 'ignored')
    await fs.symlink('ignored.png', path.join(data, 'alias.png'))
    for (const [file, code] of [['missing.svg', 'git_favicon_missing'], ['ignored.png', 'git_ignored_path'],
      ['alias.png', 'git_path_alias'], ['notes/hello.md', 'git_favicon_unsupported']]) {
      expect(await patch(file)).toMatchObject({ status: 409, body: { error: { code } } })
    }
    expect(await patch('ignored.png', false)).toMatchObject({ status: 200 })
    expect((await snapshot()).manifest.blog.favicon).toBe('ignored.png')
  })

  it('reuses Git auto-commit, history and comparison', async () => {
    initGit()
    await start({ autoCommit: true })
    expect(await request('/git/remote-head')).toMatchObject({ status: 200, body: null })
    expect((await request('/capabilities')).body).toMatchObject({ git: true, autoCommit: true })
    const post = (await request(postPath)).body
    const update = await request(postPath, 'PATCH', { expected: { manifestRevision: post.manifestRevision }, patch: { title: 'Git title' }, message: 'Update title' })
    expect(update).toMatchObject({ status: 200, body: { gitCommit: { state: 'committed', message: 'Update title' } } })
    expect((await request('/git/status')).body.clean).toBe(true)
    expect((await request('/git/log?limit=1')).body.commits).toEqual([expect.objectContaining({ subject: 'Update title' })])
    expect((await request(postPath + '/log')).body.commits[0]).toMatchObject({ changes: expect.arrayContaining(['title']) })
    expect((await request(postPath + '/diff?ref=HEAD~1')).body).toMatchObject({ local: { post: { title: 'Git title' } }, remote: { post: { title: 'Hello' } }, differences: expect.arrayContaining(['title']) })
  })

  it('continues blog and article history from an older commit without repeating entries', async () => {
    initGit()
    const initial = git(data, 'rev-parse', 'HEAD')
    await fs.writeFile(path.join(data, 'notes/other.md'), '# Unrelated\n')
    git(data, 'commit', '-qam', 'Other article')
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Updated\n')
    git(data, 'commit', '-qam', 'Update hello')

    const firstBlog = await request('/git/log?limit=1')
    const firstPost = await request(postPath + '/log?limit=1')
    expect(firstBlog.body).toMatchObject({ commits: [{ subject: 'Update hello' }], nextCursor: expect.any(String) })
    expect(firstPost.body).toMatchObject({ commits: [{ subject: 'Update hello' }], nextCursor: initial })
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Another update\n')
    git(data, 'commit', '-qam', 'Newer entry')

    const secondBlog = await request(`/git/log?limit=1&cursor=${firstBlog.body.nextCursor}`)
    expect(secondBlog.body).toMatchObject({ commits: [{ subject: 'Other article' }], nextCursor: initial })
    expect(await request(`${postPath}/log?limit=1&cursor=${firstPost.body.nextCursor}`)).toMatchObject({ status: 200, body: {
      commits: [{ subject: 'Initial blog' }], nextCursor: null,
    } })
    expect((await request('/git/log?cursor=HEAD')).status).toBe(400)
  })

  it('uses the article route in automatic update and rename messages', async () => {
    initGit()
    await start({ autoCommit: true })
    const update = async (patch: Record<string, string>) => {
      const post = (await request(postPath)).body
      return request(postPath, 'PATCH', { expected: { manifestRevision: post.manifestRevision }, patch })
    }
    expect(await update({ title: 'Git title' })).toMatchObject({ status: 200, body: { gitCommit: { message: 'albaz: update hello' } } })
    expect(await update({ routePath: 'guides/hello' })).toMatchObject({ status: 200, body: { gitCommit: { message: 'albaz: update hello → guides/hello' } } })
    expect(git(data, 'log', '-1', '--format=%s')).toBe('albaz: update hello → guides/hello')
  })

  it('previews other workspace changes on demand without changing the commit scope or index', async () => {
    await fs.writeFile(path.join(data, 'old.txt'), 'removed\n')
    initGit()
    await fs.unlink(path.join(data, 'old.txt'))
    await fs.writeFile(path.join(data, 'notes/staged.txt'), 'staged\n')
    git(data, 'add', 'notes/staged.txt')
    await fs.writeFile(path.join(data, 'new file.txt'), 'untracked\n')
    const patch = (file: string) => request('/git/workspace/patch?' + new URLSearchParams({ file }))
    expect((await patch('old.txt')).body.patch).toContain('-removed')
    expect((await patch('notes/staged.txt')).body.patch).toContain('+staged')
    expect((await patch('new file.txt')).body.patch).toContain('+untracked')
    expect(git(data, 'diff', '--cached', '--name-only')).toBe('notes/staged.txt')
    const plan = (await request('/git/commit/plan')).body
    expect(plan.files).toEqual([])
    expect(plan.excluded).toHaveLength(3)
    expect(plan.excluded.every((file: object) => ! ('patch' in file))).toBe(true)
    for (const file of ['notes', 'notes/hello.md', '../outside', '.git/config', 'notes/.git/HEAD']) {
      expect(await patch(file)).toMatchObject({ status: 409 })
    }
  })

  it('previews dotfiles and other Git-visible files but not ignored files or symlink targets', async () => {
    await fs.writeFile(path.join(data, '.tracked'), 'original')
    initGit()
    await fs.writeFile(path.join(data, '.gitignore'), '.tracked\n.env\n')
    await fs.writeFile(path.join(data, '.tracked'), 'changed')
    await fs.writeFile(path.join(data, '.env'), 'ignored content')
    await fs.writeFile(path.join(data, '@albaz/other#1'), 'extra')
    await fs.symlink('.env', path.join(data, 'alias'))
    const patch = (file: string) => request('/git/workspace/patch?' + new URLSearchParams({ file }))
    const plan = (await request('/git/commit/plan')).body
    expect(plan.files).toMatchObject([{ path: '.gitignore', patch: expect.stringContaining('+.env') }])
    expect(plan.message).toBe('albaz: update .gitignore')
    expect(plan.excluded.map((file: { path: string }) => file.path).sort()).toEqual(['.tracked', '@albaz/other#1', 'alias'])
    expect((await patch('.gitignore')).body.patch).toContain('+.env')
    expect((await patch('.tracked')).body.patch).toContain('+changed')
    expect((await patch('@albaz/other#1')).body.patch).toContain('+extra')
    expect((await patch('.env')).status).toBe(409)
    const link = (await patch('alias')).body.patch
    expect(link).toContain('+.env')
    expect(link).not.toContain('ignored content')
  })

  it('paginates file history by path and reads historical text without restoring to disk', async () => {
    initGit()
    const file = path.join(data, 'notes/.gitignore')
    const log = '/git/file/log?path=notes/.gitignore&limit=1'
    const version = '/git/file/version?path=notes/.gitignore&hash='
    await fs.writeFile(file, 'old\r\n')
    git(data, 'add', 'notes/.gitignore')
    git(data, 'commit', '-qm', 'Add rules')
    const initial = git(data, 'rev-parse', 'HEAD')
    await fs.writeFile(path.join(data, '.gitignore'), '*.tmp\n')
    git(data, 'add', '.gitignore')
    git(data, 'commit', '-qm', 'Other directory')
    git(data, 'rm', 'notes/.gitignore')
    git(data, 'commit', '-qm', 'Delete rules')
    const latest = (await request(log)).body
    expect(latest).toMatchObject({ nextCursor: initial, commits: [{ subject: 'Delete rules' }] })
    expect((await request(log + '&cursor=' + latest.nextCursor)).body).toMatchObject({ nextCursor: null, commits: [{ subject: 'Add rules' }] })
    expect((await request(version + initial)).body).toMatchObject({ text: 'old\r\n', patch: expect.stringContaining('+old') })
    expect((await request(version + latest.commits[0].hash)).body.text).toBeNull()
    expect((await request(version + 'HEAD')).status).toBe(400)
    expect((await request('/git/file/log?path=notes/hello.md')).status).toBe(400)
    await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('previews ignore rules with Git including parent rules, exceptions and tracked files without writes', async () => {
    git(root, 'init', '-q', '-b', 'main')
    await fs.writeFile(path.join(root, '.gitignore'), '*.log\n')
    await fs.writeFile(path.join(data, 'notes/.gitignore'), 'old.txt\n')
    for (const file of ['old.txt', 'new.txt', 'keep.txt', 'trace.log']) await fs.writeFile(path.join(data, 'notes', file), '')
    git(root, 'add', 'data/notes/hello.md')
    const before = git(root, 'status', '--porcelain', '-uall')
    const preview = await request('/git/file/preview?path=notes/.gitignore', 'POST', {
      text: '*\n!.gitignore\n!old.txt\n!keep.txt\n!trace.log\n',
    })
    expect(preview).toMatchObject({ status: 200, body: {
      ignored: ['notes/new.txt', 'notes/other.md'], included: ['notes/old.txt', 'notes/trace.log'], tracked: ['notes/hello.md'],
    } })
    expect(git(root, 'status', '--porcelain', '-uall')).toBe(before)
    expect(await fs.readFile(path.join(data, 'notes/.gitignore'), 'utf8')).toBe('old.txt\n')
    expect((await request('/git/file/preview?path=.gitignore', 'POST', { text: '*.txt\n' })).body.ignored)
      .toEqual(['notes/keep.txt', 'notes/new.txt'])
    expect((await request('/git/file/preview?path=notes/hello.md', 'POST', { text: '*' })).status).toBe(400)
  })

  it('edits repository files with independent private drafts and checks disk revisions', async () => {
    initGit()
    const file = '/git/file?path=notes/.gitignore'
    const draft = '/git/file/draft?path=notes/.gitignore'
    const value = { text: 'old\r\n', base: null }
    expect((await request(file)).body.revision).toBeNull()
    const saved = (await request(draft, 'PUT', { expected: null, value })).body
    expect((await request(draft)).body.value).toEqual(value)
    expect((await request('/drafts')).body).toEqual([])
    expect((await request(draft, 'PUT', { expected: null, value })).status).toBe(409)
    expect(git(data, 'status', '--porcelain')).toBe('')
    const write = (expected: string | null, text: string) => request(file, 'PUT', { expected, text })
    const created = await write(null, value.text)
    expect(created).toMatchObject({ status: 200, body: { text: value.text, commitRevision: expect.any(String) } })
    expect((await write(null, 'collision')).status).toBe(409)
    expect((await request('/git/files')).body).toMatchObject({ paths: ['notes/.gitignore'], drafts: ['notes/.gitignore'] })
    await fs.writeFile(path.join(data, 'notes/.gitignore'), 'external')
    expect((await write(created.body.revision, 'stale')).status).toBe(409)
    expect((await request(file)).body.text).toBe('external')
    expect((await request(draft, 'PUT', { expected: saved.revision, value: null })).body).toBeNull()
    await fs.symlink(root, path.join(data, 'alias'))
    for (const name of ['notes/hello.md', '.git/.gitignore', '../.gitignore', 'alias/.gitignore']) {
      expect((await request('/git/file?path=' + name, 'PUT', { expected: null, text: 'no' })).status).toBeGreaterThanOrEqual(400)
    }
    expect(git(data, 'status', '--porcelain', '--', '@albaz')).toBe('')
  })

  it('reviews repository files separately from articles and commits only the selected ignore file', { timeout: 15_000 }, async () => {
    initGit()
    await fs.writeFile(path.join(data, '.gitignore'), 'cache/\n')
    await fs.writeFile(path.join(data, 'notes/.gitignore'), 'draft/\n')
    await fs.writeFile(path.join(data, 'notes/hello.md'), 'new body')
    await fs.writeFile(path.join(data, 'extra.txt'), 'extra')
    git(data, 'add', 'extra.txt')
    const plan = async () => (await request('/git/commit/plan')).body
    const commit = (file: string, expectedRevision: string) => request('/git/commit?' +
      new URLSearchParams({ type: 'repository', path: file }), 'POST', { expectedRevision })
    const reviewed = await plan()
    const nested = (plan: typeof reviewed) => plan.files.find((file: { path: string }) => file.path === 'notes/.gitignore')
    expect(reviewed.files).toHaveLength(3)
    expect(reviewed.files).toContainEqual(expect.objectContaining({ path: '.gitignore', revision: expect.any(String) }))
    expect(nested(reviewed).revision).toEqual(expect.any(String))
    expect(reviewed.excluded).toMatchObject([{ path: 'extra.txt' }])
    expect(reviewed.message).toContain('- create notes/.gitignore')
    const article = (await request('/git/commit/plan?type=post&id=' + encodeURIComponent(id))).body
    expect(article.files).toMatchObject([{ path: 'notes/hello.md' }])
    const revision = nested(reviewed).revision
    expect((await commit('extra.txt', revision)).status).toBe(409)
    expect((await commit('.gitignore', revision)).status).toBe(409)
    await fs.writeFile(path.join(data, 'notes/.gitignore'), 'changed/\n')
    expect(await commit('notes/.gitignore', revision)).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    expect(await commit('notes/.gitignore', nested(await plan()).revision)).toMatchObject({
      status: 200, body: { paths: ['notes/.gitignore'], message: 'albaz: update notes/.gitignore' },
    })
    expect(git(data, 'diff', '--name-only', 'HEAD^', 'HEAD')).toBe('notes/.gitignore')
    expect(git(data, 'diff', '--cached', '--name-only')).toBe('extra.txt')
    await fs.unlink(path.join(data, 'notes/.gitignore'))
    const removal = nested(await plan())
    expect((await commit(removal.path, removal.revision)).status).toBe(200)
    const all = await plan()
    const result = await request('/git/commit', 'POST', { expectedRevision: all.revision })
    expect(result.status).toBe(200)
    expect(result.body.paths.sort()).toEqual(['.gitignore', 'notes/hello.md'])
    expect(git(data, 'diff', '--cached', '--name-only')).toBe('extra.txt')
  })

  it('commits a reviewed set of blog files and leaves unrelated staged changes alone', async () => {
    initGit()
    const initial = git(data, 'rev-parse', 'HEAD')
    await fs.writeFile(path.join(data, 'unrelated.txt'), 'not a blog file')
    git(data, 'add', 'unrelated.txt')
    const before = await snapshot()
    const create = await request('/posts', 'POST', { expectedManifestRevision: before.revision, title: 'New', summary: '', tags: [], routePath: 'new', content: { path: 'notes/new.md', mediaType: 'text/markdown', text: 'New article' }, commit: false })
    expect(create.status).toBe(200)
    expect(git(data, 'rev-parse', 'HEAD')).toBe(initial)
    const reviewed = (await request('/git/commit/plan')).body
    expect(reviewed).toMatchObject({ branch: 'main', message: 'albaz: create new', files: [{ path: '@albaz/index.json' }, { path: 'notes/new.md', patch: expect.stringContaining('+New article') }], excluded: [{ path: 'unrelated.txt' }] })
    await fs.writeFile(path.join(data, 'notes/new.md'), 'Different article')
    expect(await request('/git/commit', 'POST', { expectedRevision: reviewed.revision })).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    expect(git(data, 'rev-parse', 'HEAD')).toBe(initial)
    await fs.writeFile(path.join(data, 'notes/new.md'), 'New article')
    const committed = await request('/git/commit', 'POST', { expectedRevision: reviewed.revision, message: 'Reviewed changes' })
    expect(committed).toMatchObject({ status: 200, body: { state: 'committed', message: 'Reviewed changes', paths: ['@albaz/index.json', 'notes/new.md'] } })
    expect(git(data, 'diff', '--cached', '--name-only')).toBe('unrelated.txt')
    expect(git(data, 'show', 'HEAD:notes/new.md')).toBe('New article')
  })

  it('names global article-only commits by route and lists the actions in mixed commits', { timeout: 15_000 }, async () => {
    initGit()
    const update = async (route: string, patch: unknown) => (await request(route, 'PATCH', {
      expected: { manifestRevision: (await snapshot()).revision }, patch, commit: false,
    })).status
    expect(await update(postPath, { routePath: 'new/hello' })).toBe(200)
    const renamed = (await request('/git/commit/plan')).body
    expect(renamed.message).toBe('albaz: update hello → new/hello')
    expect(await request('/git/commit', 'POST', { expectedRevision: renamed.revision })).toMatchObject({ status: 200 })
    expect((await request(postPath, 'DELETE', { expectedManifestRevision: (await snapshot()).revision })).status).toBe(200)
    expect((await request('/git/commit/plan')).body.message).toBe('albaz: remove new/hello')
    expect(await update('/posts/other-id', { title: 'Other change' })).toBe(200)
    expect((await request('/posts', 'POST', {
      expectedManifestRevision: (await snapshot()).revision, routePath: 'new', title: 'New', summary: '', tags: [],
      content: { path: 'notes/new.md', mediaType: 'text/markdown', text: 'New article' }, commit: false,
    })).status).toBe(200)
    const mixedMessage = 'albaz: update blog data\n\n- update other\n- create new\n- remove new/hello'
    const mixed = (await request('/git/commit/plan')).body
    expect(mixed.message).toBe(mixedMessage)
    expect(await request('/git/commit', 'POST', { expectedRevision: mixed.revision })).toMatchObject({ status: 200 })
    expect(git(data, 'show', '-s', '--format=%B', 'HEAD')).toBe(mixedMessage)
    const hash = git(data, 'rev-parse', 'HEAD')
    expect(await request(`/git/commit/reword?hash=${hash}`)).toMatchObject({ status: 200, body: { message: mixedMessage, suggestion: mixedMessage } })
  })

  it('rewords an unpublished article commit without changing any commit trees', { timeout: 15_000 }, async () => {
    initGit()
    const base = git(data, 'rev-parse', 'HEAD')
    const remote = path.join(root, 'remote.git')
    git(root, 'init', '--bare', '-q', remote)
    git(data, 'remote', 'add', 'origin', remote)
    git(data, 'push', '-qu', 'origin', 'main')
    const created = await request('/posts', 'POST', {
      expectedManifestRevision: (await snapshot()).revision, routePath: 'notes/new', title: 'New', summary: '', tags: [],
      content: { path: 'notes/new.md', mediaType: 'text/markdown', text: 'New article' }, commit: true, message: 'Old subject\n\nKeep this body',
    })
    expect(created.status).toBe(200)
    const hash = git(data, 'rev-parse', 'HEAD')
    git(data, 'commit', '--allow-empty', '-qm', 'Keep this commit')
    const head = git(data, 'rev-parse', 'HEAD')
    const commits = () => git(data, 'log', '-2', '--format=%T %an %aI %cn %cI')
    const trees = commits()
    const url = `/git/commit/reword?hash=${hash}`
    expect(await request(url)).toMatchObject({ status: 200, body: { branch: 'main', head, hash, count: 2, suggestion: 'albaz: create notes/new\n\nKeep this body', message: 'Old subject\n\nKeep this body' } })
    expect(await request(url, 'POST', { branch: 'main', head: base })).toMatchObject({ status: 409, body: { error: { code: 'git_reword_stale' } } })
    const rewritten = await request(url, 'POST', { branch: 'main', head })
    expect(rewritten).toMatchObject({ status: 200, body: { state: 'rewritten', backupRef: expect.stringMatching(/^refs\/albaz\/reword\//) } })
    expect(git(data, 'rev-parse', rewritten.body.backupRef)).toBe(head)
    expect(git(data, 'rev-parse', 'HEAD^^')).toBe(base)
    expect(commits()).toBe(trees)
    expect(git(data, 'status', '--porcelain')).toBe('')
    expect(git(data, 'show', '-s', '--format=%B', 'HEAD^')).toBe('albaz: create notes/new\n\nKeep this body')
    expect(git(data, 'show', '-s', '--format=%B', 'HEAD')).toBe('Keep this commit')
    const tip = git(data, 'rev-parse', 'HEAD')
    const manual = await request(`/git/commit/reword?hash=${tip}`, 'POST', { branch: 'main', head: tip, message: 'Manual subject\n\nManual body' })
    expect(manual).toMatchObject({ status: 200, body: { state: 'rewritten' } })
    expect(git(data, 'show', '-s', '--format=%B', 'HEAD')).toBe('Manual subject\n\nManual body')
    expect(commits()).toBe(trees)
    expect(git(remote, 'rev-parse', 'refs/heads/main')).toBe(base)
  })

  it('blocks rewording a commit advertised on a remote without a local tracking ref', async () => {
    initGit()
    const remote = path.join(root, 'remote.git')
    git(root, 'init', '--bare', '-q', remote)
    git(data, 'push', '-q', remote, 'HEAD:refs/heads/published')
    git(data, 'remote', 'add', 'origin', remote)
    expect(git(data, 'branch', '-r')).toBe('')
    const hash = git(data, 'rev-parse', 'HEAD')
    const url = `/git/commit/reword?hash=${hash}`
    expect(await request(url, 'POST', { head: hash, branch: 'main', message: 'Do not rewrite' })).toMatchObject({ status: 409, body: { error: { code: 'git_reword_shared' } } })
    expect(git(data, 'rev-parse', 'HEAD')).toBe(hash)
    expect(git(data, 'for-each-ref', 'refs/albaz')).toBe('')
  })

  it('does not reword while files are modified or across a merge', async () => {
    initGit()
    const hash = git(data, 'rev-parse', 'HEAD')
    const url = `/git/commit/reword?hash=${hash}`
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Draft')
    expect(await request(url, 'POST', { branch: 'main', head: hash, message: 'Blocked' })).toMatchObject({ status: 409, body: { error: { code: 'git_reword_dirty' } } })
    expect(await fs.readFile(path.join(data, 'notes/hello.md'), 'utf8')).toBe('# Draft')
    git(data, 'switch', '-qc', 'side')
    git(data, 'commit', '-qam', 'Side change')
    git(data, 'switch', '-q', 'main')
    git(data, 'merge', '--no-ff', '-qm', 'Merge side', 'side')
    const head = git(data, 'rev-parse', 'HEAD')
    expect(await request(url, 'POST', { branch: 'main', head, message: 'Blocked' })).toMatchObject({ status: 409, body: { error: { code: 'git_reword_non_linear' } } })
    expect(git(data, 'rev-parse', 'HEAD')).toBe(head)
    expect(git(data, 'for-each-ref', 'refs/albaz')).toBe('')
  })

  it('limits individual workspace choices to partially staged managed files', async () => {
    initGit()
    const body = 'notes/hello.md'
    const extra = 'notes/extra.txt'
    for (const file of [body, extra]) {
      await fs.writeFile(path.join(data, file), 'staged')
      git(data, 'add', file)
      await fs.writeFile(path.join(data, file), 'local')
    }
    const plan = (await request('/git/commit/plan')).body
    const commit = (file: string) => request('/git/commit?type=workspace-file&path=' + file, 'POST', {
      expectedRevision: plan.revision, versions: [{ path: file, version: 'staged' }],
    })
    expect((await commit(extra)).status).toBe(409)
    expect((await commit(body)).status).toBe(200)
    expect(git(data, 'show', 'HEAD:' + body)).toBe('staged')
    expect(git(data, 'diff', '--cached', '--name-only')).toBe(extra)
    expect(await fs.readFile(path.join(data, body), 'utf8')).toBe('local')
  })

  it('reviews both sides of staged files, rejects stale choices and commits only selected versions', async () => {
    initGit()
    const file = '.gitignore'
    const write = (text: string) => fs.writeFile(path.join(data, file), text)
    const plan = async () => (await request('/git/commit/plan')).body
    const commit = (expectedRevision: string, version?: string) => request('/git/commit?type=repository&path=.gitignore',
      'POST', { expectedRevision, versions: version && [{ path: file, version }] })
    await write('one\n')
    git(data, 'add', file)
    const staged = (await plan()).files[0]
    expect(staged).toMatchObject({ staging: { state: 'staged' }, patch: expect.stringContaining('+one') })
    expect((await commit(staged.revision)).status).toBe(200)
    await write('two\n')
    await fs.writeFile(path.join(data, 'private.txt'), 'unrelated')
    git(data, 'add', file, 'private.txt')
    await write('three\n')
    const partial = (await plan()).files[0]
    expect(partial).toMatchObject({ staging: { state: 'partial', stagedPatch: expect.stringContaining('+two'),
      unstagedPatch: expect.stringContaining('+three') }, patch: expect.stringContaining('-one') })
    expect((await commit(partial.revision)).body.error.code).toBe('git_version_required')
    await write('four\n')
    git(data, 'add', file)
    await write('three\n')
    expect((await commit(partial.revision, 'staged')).body.error.code).toBe('git_commit_plan_stale')
    expect((await commit((await plan()).files[0].revision, 'staged')).status).toBe(200)
    expect(git(data, 'show', 'HEAD:' + file)).toBe('four')
    expect(git(data, 'show', ':' + file)).toBe('four')
    expect(await fs.readFile(path.join(data, file), 'utf8')).toBe('three\n')
    git(data, 'add', file)
    await write('five\n')
    await fs.writeFile(path.join(data, 'notes/hello.md'), 'draft')
    git(data, 'add', 'notes/hello.md')
    await fs.writeFile(path.join(data, 'notes/hello.md'), 'latest')
    const expectedRevision = (await plan()).revision
    const versions = [{ path: file, version: 'worktree' }]
    expect((await request('/git/commit', 'POST', { expectedRevision, versions })).status).toBe(409)
    versions.push({ path: 'notes/hello.md', version: 'staged' })
    expect((await request('/git/commit', 'POST', { expectedRevision, versions })).status).toBe(200)
    expect(git(data, 'show', 'HEAD:' + file)).toBe('five')
    expect(git(data, 'show', 'HEAD:notes/hello.md')).toBe('draft')
    expect(git(data, 'diff', '--cached', '--name-only')).toBe('private.txt')
    expect(git(data, 'diff', '--name-only')).toBe('notes/hello.md')
  })

  it('accepts a fully staged manifest alongside moved and removed content', async () => {
    initGit()
    const first = (await request(postPath + '/move/plan', 'POST', { destinationPath: 'moved/hello.md' })).body
    expect((await request(postPath + '/move', 'POST', { destinationPath: first.destinationPath, manifestRevision: first.manifestRevision, contentRevisions: first.contentRevisions })).status).toBe(200)
    git(data, 'add', '@albaz/index.json')
    const ready = (await request('/git/commit/plan')).body
    expect(ready.files).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '@albaz/index.json', staging: expect.objectContaining({ state: 'staged' }) }),
      expect.objectContaining({ path: 'notes/hello.md', worktree: 'D' }),
      expect.objectContaining({ path: 'moved/hello.md', worktree: '?' }),
    ]))
    expect(await request('/git/commit', 'POST', { expectedRevision: ready.revision })).toMatchObject({ status: 200, body: { state: 'committed' } })
    expect(git(data, 'status', '--porcelain')).toBe('')
  })

  it('commits a saved article without including another article’s files', async () => {
    initGit()
    const saved = await request(postPath, 'PATCH', {
      expected: { manifestRevision: (await snapshot()).revision, contentRevision: revisionOf(original) },
      patch: { content: { text: '# Saved article' } }, commit: false,
    })
    expect(saved.status).toBe(200)
    await fs.writeFile(path.join(data, 'notes/other.md'), '# Unrelated change')
    const query = '?' + new URLSearchParams({ post: id })
    const plan = (await request('/git/commit/plan' + query)).body
    expect(plan.files.map((file: { path: string }) => file.path)).toEqual(['@albaz/index.json', 'notes/hello.md'])
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: plan.revision })).toMatchObject({ status: 200, body: { state: 'committed' } })
    expect(git(data, 'log', '-1', '--format=%s')).toBe('albaz: update hello')
    expect(git(data, 'show', 'HEAD:notes/hello.md')).toBe('# Saved article')
    expect(git(data, 'show', 'HEAD:notes/other.md')).toBe(other.trimEnd())
    expect(git(data, 'show', ':notes/other.md')).toBe(other.trimEnd())
    expect(await fs.readFile(path.join(data, 'notes/other.md'), 'utf8')).toBe('# Unrelated change')
    expect(git(data, 'diff', '--name-only')).toBe('notes/other.md')
    expect((await request('/git/commit/plan' + query)).body.files).toEqual([])
  })

  it('commits one saved article while preserving staged and unstaged edits in the same manifest', async () => {
    initGit()
    const index = '@albaz/index.json'
    await request('/blog', 'PATCH', { expectedManifestRevision: (await snapshot()).revision, title: 'Staged blog' })
    git(data, 'add', index)
    const query = '?' + new URLSearchParams({ post: id })
    const updateTitle = async (route: string, title: string) => request(route, 'PATCH', {
      expected: { manifestRevision: (await snapshot()).revision }, patch: { title }, commit: false,
    })
    expect((await updateTitle(postPath, 'Saved title')).status).toBe(200)
    const initialPlan = (await request('/git/commit/plan' + query)).body
    expect((await updateTitle('/posts/other-id', 'Other title')).status).toBe(200)
    const shared = (await request('/git/commit/plan' + query)).body
    expect(shared.files[0].blocked).toBeUndefined()
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: initialPlan.revision })).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: shared.revision })).toMatchObject({ status: 200 })
    const head = JSON.parse(git(data, 'show', 'HEAD:' + index))
    expect(head.blog.title).toBe('Blog')
    expect(head.posts[0].title).toBe('Saved title')
    expect(head.posts[1].title).toBe('Other')
    expect(JSON.parse(git(data, 'show', ':' + index))).toEqual({ ...head, blog: { title: 'Staged blog' } })
    expect((await snapshot()).manifest.posts[1].title).toBe('Other title')
    expect((await request('/git/commit/plan' + query)).body.files).toEqual([])
  })

  it('saves and commits new articles out of order without pulling in other articles', async () => {
    initGit()
    const create = async (name: string, commit: boolean) => request('/posts', 'POST', {
      expectedManifestRevision: (await snapshot()).revision, title: name, summary: '', tags: [], routePath: name,
      content: { path: name + '.md', mediaType: 'text/markdown', text: name }, commit,
    })
    const first = await create('first', false)
    expect((await create('second', true)).status).toBe(200)
    const head = () => JSON.parse(git(data, 'show', 'HEAD:@albaz/index.json'))
    expect(head().posts.map((p: { title: string }) => p.title)).toEqual(['Hello', 'Other', 'second'])
    expect(git(data, 'ls-tree', '--name-only', 'HEAD', '--', 'first.md')).toBe('')
    const query = '?post=' + first.body.id
    const plan = (await request('/git/commit/plan' + query)).body
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: plan.revision })).toMatchObject({ status: 200 })
    expect(head()).toEqual((await snapshot()).manifest)
    expect(git(data, 'status', '--porcelain')).toBe('')
  })

  it('blocks conflicting routes and requires a choice for separately staged article metadata', async () => {
    initGit()
    const index = '@albaz/index.json'
    const update = async (route: string, patch: object, commit = false) => request(route, 'PATCH', {
      expected: { manifestRevision: (await snapshot()).revision }, patch, commit,
    })
    await update('/posts/other-id', { routePath: 'new' })
    expect(await update(postPath, { routePath: 'other' }, true)).toMatchObject({ status: 409, body: { error: { code: 'git_post_conflict' } } })
    expect((await snapshot()).manifest.posts[0].route.path).toBe('hello')
    await update(postPath, { title: 'Staged' })
    git(data, 'add', index)
    await update(postPath, { title: 'Local' })
    const query = '?' + new URLSearchParams({ post: id })
    const plan = (await request('/git/commit/plan' + query)).body
    expect(plan.files[0].staging.state).toBe('partial')
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: plan.revision })).toMatchObject({ status: 409 })
    expect(JSON.parse(git(data, 'show', ':' + index)).posts[0].title).toBe('Staged')
    const result = await request('/git/commit' + query, 'POST', { expectedRevision: plan.revision, versions: [{ path: index, version: 'staged' }] })
    expect(result.status).toBe(200)
    expect(JSON.parse(git(data, 'show', 'HEAD:' + index)).posts[0].title).toBe('Staged')
    expect(JSON.parse(git(data, 'show', 'HEAD:' + index)).posts[1].route.path).toBe('other')
    expect(JSON.parse(git(data, 'show', ':' + index)).posts[1].route.path).toBe('new')
    expect((await snapshot()).manifest.posts[0].title).toBe('Local')
  })

  it('commits a reviewed dependency alone and rejects other files and stale assets', async () => {
    const indexed = ManifestV1.parse(manifest)
    const pathInData = 'notes/图 片.png'
    for (const post of indexed.posts) post.content.dependencies = [{ path: pathInData, source: 'manual' }]
    await fs.writeFile(path.join(data, '@albaz/index.json'), JSON.stringify(indexed))
    initGit()
    await fs.writeFile(path.join(data, pathInData), 'before')
    await fs.writeFile(path.join(data, 'private.txt'), 'unrelated')
    await fs.writeFile(path.join(data, 'notes/hello.md'), 'local edit')
    const plan = async () => (await request('/git/commit/plan?' + new URLSearchParams({ type: 'post', id }))).body
    const commit = async (file: string, expectedRevision: string) => request('/git/commit?' +
      new URLSearchParams({ type: 'asset', path: file, post: id }), 'POST', { expectedRevision })
    const reviewed = await plan()
    expect(reviewed.assets).toEqual([{ path: pathInData, shared: true, revision: expect.any(String) }])
    const revision = reviewed.assets[0].revision
    for (const file of ['private.txt', 'notes/hello.md']) expect((await commit(file, revision)).status).toBe(409)
    expect((await commit('@albaz/index.json', revision)).status).toBe(400)
    await fs.writeFile(path.join(data, pathInData), 'after')
    expect((await commit(pathInData, revision)).status).toBe(409)
    expect(await commit(pathInData, (await plan()).assets[0].revision)).toMatchObject({
      status: 200, body: { paths: [pathInData], state: 'committed' },
    })
    expect(git(data, 'show', 'HEAD:' + pathInData)).toBe('after')
    expect(git(data, 'show', 'HEAD:notes/hello.md')).toBe(original.trimEnd())
    expect((await plan()).assets).toEqual([])
  })

  it('reviews exclusive dependencies with an article and shared dependencies with the blog', async () => {
    const shared = 'notes/shared.typ'
    const cover = 'notes/cover.png'
    const indexed = ManifestV1.parse(manifest)
    const dependency = (path: string) => ({ path, source: 'manual' as const })
    indexed.posts[0].content.dependencies = [dependency(cover), dependency(shared)]
    indexed.posts[1].content.dependencies = [dependency(shared)]
    await fs.writeFile(path.join(data, '@albaz/index.json'), JSON.stringify(indexed))
    await fs.writeFile(path.join(data, shared), '// Old')
    initGit()
    await fs.writeFile(path.join(data, cover), Buffer.of(255, 0))
    await fs.writeFile(path.join(data, shared), '// New')
    const query = '?' + new URLSearchParams({ post: id })
    const plan = (await request('/git/commit/plan' + query)).body
    expect(plan.files.map((file: { path: string }) => file.path)).toEqual([cover])
    expect(plan.message).toBe('albaz: update ' + cover)
    await fs.writeFile(path.join(data, cover), Buffer.of(254, 0))
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: plan.revision })).toMatchObject({ status: 409, body: { error: { code: 'git_commit_plan_stale' } } })
    const refreshed = (await request('/git/commit/plan' + query)).body
    expect(await request('/git/commit' + query, 'POST', { expectedRevision: refreshed.revision })).toMatchObject({ status: 200, body: { paths: [cover] } })
    const global = (await request('/git/commit/plan')).body
    expect(global.files.map((file: { path: string }) => file.path)).toEqual([shared])
    expect(global.message).toBe('albaz: update ' + shared)
    expect(await request('/git/commit', 'POST', { expectedRevision: global.revision })).toMatchObject({ status: 200, body: { paths: [shared] } })
    const head = git(data, 'rev-parse', 'HEAD')
    expect(await request(`/git/commit/changes?hash=${head}`)).toMatchObject({ status: 200, body: { posts: [
      { id, files: [{ path: shared }] }, { id: 'other-id', files: [{ path: shared }] },
    ], otherFiles: [] } })
    expect((await request(postPath + '/log')).body.commits[0]).toMatchObject({ hash: head, changes: ['content.dependencies'] })
  })

  it('compares deployed data and pushes only an explicitly confirmed Git plan', async () => {
    initGit()
    const remote = path.join(root, 'remote.git')
    await fs.mkdir(remote)
    git(remote, 'init', '--bare', '-q', '-b', 'main')
    git(data, 'remote', 'add', 'origin', remote)
    git(data, 'push', '-qu', 'origin', 'main')
    const initial = git(remote, 'rev-parse', 'main')
    expect(await request('/git/remote-head')).toMatchObject({ status: 200, body: { source: 'upstream', target: 'origin/main', revision: initial } })
    expect(await request('/publish/pending-count')).toMatchObject({ status: 200, body: { count: null } })
    remoteServer = http.createServer((req, res) => {
      if (req.url === '/@albaz/index.json') res.end(JSON.stringify(manifest))
      else res.end(req.url === '/notes/hello.md' ? original : other)
    })
    await new Promise<void>(resolve => remoteServer!.listen(0, '127.0.0.1', resolve))
    const address = remoteServer.address()
    if (! address || typeof address === 'string') throw new Error('Expected an HTTP address')
    await start({ autoCommit: true, publication: {}, resolveDeployment: () => `http://127.0.0.1:${address.port}/` })
    expect(await request('/publish/pending-count')).toMatchObject({ status: 200, body: { count: 0 } })
    expect(await request('/git/remote-head')).toMatchObject({ status: 200, body: { source: 'publication', target: 'origin/main', revision: initial } })
    const before = await snapshot()
    await request('/blog', 'PATCH', { expectedManifestRevision: before.revision, title: 'Published title' })
    expect(await request('/publish/pending-count')).toMatchObject({ status: 200, body: { count: 0 } })
    const updateTitle = async (title: string) => {
      const current = (await request(postPath)).body
      expect(await request(postPath, 'PATCH', { expected: { manifestRevision: current.manifestRevision }, patch: { title } })).toMatchObject({ status: 200 })
    }
    await updateTitle('First edit')
    await updateTitle('Published article title')
    expect(await request('/publish/pending-count')).toMatchObject({ status: 200, body: { count: 1 } })
    const preview = await request('/publish/plan', 'POST')
    expect(preview).toMatchObject({ status: 200, body: { plan: { target: 'origin/main', remoteRevision: initial }, deployment: { state: 'pending' } } })
    expect(preview.body.plan).not.toHaveProperty('reader')
    expect(git(remote, 'rev-parse', 'main')).toBe(initial)
    const { target, revision, remoteRevision, sourceBranch } = preview.body.plan
    const expected = { target, revision, remoteRevision, sourceBranch }
    expect((await request('/publish', 'POST', { expected: { ...expected, revision: initial } })).status).toBe(409)
    expect(git(remote, 'rev-parse', 'main')).toBe(initial)
    const pushed = await request('/publish', 'POST', { expected })
    expect(pushed).toMatchObject({ status: 200, body: { state: 'published', revision } })
    expect(pushed.body).not.toHaveProperty('deployment')
    expect(await request(`/publish/deployment?revision=${revision}`)).toMatchObject({ status: 200, body: { state: 'pending' } })
    expect(git(remote, 'rev-parse', 'main')).toBe(revision)
    expect(await request('/publish/pending-count')).toMatchObject({ status: 200, body: { count: 0 } })
    expect((await request('/deployment?verify=true')).body).toMatchObject({ manifestMatches: false, posts: [{ deployment: { state: 'changed' } }, { deployment: { state: 'published' } }] })
  })

  it('blocks missing and ignored dependencies, then verifies the exact published dependency bytes over HTTP', async () => {
    const dep = 'notes/cover.png'
    const expectedBytes = Buffer.of(255, 0, 1)
    const indexed = ManifestV1.parse(manifest)
    indexed.posts[0].content.dependencies = [{ path: dep, source: 'manual' }]
    await fs.writeFile(path.join(data, '@albaz/index.json'), JSON.stringify(indexed))
    await fs.writeFile(path.join(data, '.gitignore'), `${dep}\n`)
    initGit()
    const remote = path.join(root, 'remote.git')
    await fs.mkdir(remote)
    git(remote, 'init', '--bare', '-q', '-b', 'main')
    git(data, 'remote', 'add', 'origin', remote)
    git(data, 'push', '-qu', 'origin', 'main')
    let online: Buffer | undefined
    remoteServer = http.createServer((req, res) => {
      if (req.url === '/@albaz/index.json') res.end(JSON.stringify(indexed))
      else if (req.url === '/notes/hello.md') res.end(original)
      else if (req.url === '/notes/other.md') res.end(other)
      else if (req.url === `/${dep}` && online) res.end(online)
      else { res.statusCode = 404; res.end() }
    })
    await new Promise<void>(resolve => remoteServer!.listen(0, '127.0.0.1', resolve))
    const address = remoteServer.address()
    if (! address || typeof address === 'string') throw new Error('Expected an HTTP address')
    await start({ publication: {}, resolveDeployment: () => `http://127.0.0.1:${address.port}/` })
    expect(await request('/publish/plan', 'POST')).toMatchObject({ status: 422, body: { error: { code: 'publish_dependency_unavailable' } } })
    await fs.writeFile(path.join(data, dep), expectedBytes)
    expect(await request('/publish/plan', 'POST')).toMatchObject({ status: 422, body: { error: { code: 'publish_dependency_uncommitted' } } })
    await fs.writeFile(path.join(data, '.gitignore'), '')
    git(data, 'commit', '-qam', 'Unignore assets')
    const pending = (await request('/git/commit/plan')).body
    expect(await request('/git/commit', 'POST', { expectedRevision: pending.revision })).toMatchObject({ status: 200, body: { paths: [dep] } })
    const reviewed = await request('/publish/plan', 'POST')
    expect(reviewed).toMatchObject({ status: 200, body: { deployment: { state: 'pending', dependencies: { issues: [{ path: dep, state: 'missing' }] } } } })
    const { target, revision, remoteRevision, sourceBranch } = reviewed.body.plan
    expect(await request('/publish', 'POST', { expected: { target, revision, remoteRevision, sourceBranch } })).toMatchObject({ status: 200, body: { state: 'published' } })
    expect(git(remote, 'rev-parse', 'main')).toBe(revision)
    online = Buffer.of(254, 0, 1)
    const check = `/publish/deployment?revision=${revision}`
    expect(await request(check)).toMatchObject({ status: 200, body: { state: 'pending', dependencies: { issues: [{ path: dep, state: 'changed' }] } } })
    online = expectedBytes
    expect(await request(check)).toMatchObject({ status: 200, body: { state: 'confirmed', dependencies: { count: 1, issues: [] } } })
  })

  it('orders committed article versions when the deployed manifest is found in Git', async () => {
    initGit()
    const old = git(data, 'rev-parse', 'HEAD')
    const oldManifest = await fs.readFile(path.join(data, '@albaz/index.json'), 'utf8')
    const body = '# New article body\n'
    const newManifest = JSON.stringify({ ...manifest, posts: [{ ...manifest.posts[0], content: { ...manifest.posts[0].content, revision: revisionOf(body) } }, manifest.posts[1]] })
    await fs.writeFile(path.join(data, '@albaz/index.json'), newManifest)
    await fs.writeFile(path.join(data, 'notes/hello.md'), body)
    git(data, 'commit', '-qam', 'New article version')
    const newer = git(data, 'rev-parse', 'HEAD')
    let liveManifest = oldManifest
    let liveBody = original
    remoteServer = http.createServer((req, res) => res.end(req.url === '/@albaz/index.json' ? liveManifest : req.url === '/notes/hello.md' ? liveBody : other))
    await new Promise<void>(resolve => remoteServer!.listen(0, '127.0.0.1', resolve))
    const address = remoteServer.address()
    if (! address || typeof address === 'string') throw new Error('Expected an HTTP address')
    await start({ resolveDeployment: () => `http://127.0.0.1:${address.port}/` })
    const deployment = async () => {
      const response = await request('/deployment?verify=true')
      expect(response.status).toBe(200)
      return response.body.posts[0].deployment
    }
    expect(await deployment()).toMatchObject({ state: 'changed', direction: 'local-newer' })
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Uncommitted\n')
    expect(await deployment()).not.toHaveProperty('direction')
    await fs.writeFile(path.join(data, 'notes/hello.md'), body)
    liveManifest = JSON.stringify({ ...manifest, blog: { title: 'Unrecognized snapshot' } })
    expect(await deployment()).not.toHaveProperty('direction')

    git(data, 'update-ref', 'refs/remotes/origin/main', newer)
    git(data, 'checkout', '-qb', 'behind', old)
    git(data, 'remote', 'add', 'origin', path.join(root, 'unused-remote'))
    git(data, 'branch', '--set-upstream-to=origin/main', 'behind')
    liveManifest = newManifest
    liveBody = body
    expect(await deployment()).toMatchObject({ state: 'changed', direction: 'local-older' })
    await fs.writeFile(path.join(data, 'notes/hello.md'), '# Diverged\n')
    git(data, 'commit', '-qam', 'Diverged')
    expect(await deployment()).not.toHaveProperty('direction')
  })
})
