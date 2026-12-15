import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitAdapter, GitAdapterError, prepareBlogCommit } from '../src/index'
import { openFileSystemRepository } from '@albaz/admin-core'
import { MANIFEST_PATH } from '@albaz/schema'

describe('Git adapter', () => {
  let root: string
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trimEnd()

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-adapter-'))
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Albaz Test')
    git('config', 'user.email', 'test@example.test')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', path.join(root, '.git/hooks'))
    await fs.writeFile(path.join(root, 'post.md'), 'before')
    git('add', '.')
    git('commit', '-qm', 'Initial')
  })
  afterEach(async () => fs.rm(root, { recursive: true, force: true }))

  it('retains same-size unstaged edits with timestamps matching the original index', async () => {
    const adapter = await GitAdapter.open(root)
    const file = path.join(root, 'post.md')
    const index = path.join(root, '.git/index')
    const rules = path.join(root, '.gitignore')
    git('config', 'core.trustctime', 'false')
    const timestamp = Math.floor(Date.now() / 1000) - 5
    await fs.writeFile(file, 'stage1')
    await fs.utimes(file, timestamp, timestamp)
    await fs.writeFile(rules, 'one')
    git('add', '.')
    await fs.utimes(index, timestamp, timestamp)
    await fs.writeFile(file, 'stage2')
    await fs.utimes(file, timestamp, timestamp)
    const plan = await adapter.pendingCommit(await adapter.status(), new Set(), 'Rules')
    expect(plan.excluded[0]).toMatchObject({ path: 'post.md', worktree: 'M' })
    await adapter.commitRepositoryFile('.gitignore', plan.files[0].revision!)
    expect(git('show', 'HEAD:post.md')).toBe('before')
    expect(git('show', ':post.md')).toBe('stage1')
    expect(await fs.readFile(file, 'utf8')).toBe('stage2')
    expect(git('diff', '--name-only')).toBe('post.md')
  })

  it('reads fixed commits independently of the current worktree', async () => {
    const adapter = await GitAdapter.open(root)
    const reader = await adapter.reader('HEAD')
    await fs.writeFile(path.join(root, 'post.md'), 'after')
    expect((await reader.readContent('post.md')).text).toBe('before')
    expect((await adapter.status()).clean).toBe(false)
    expect((await adapter.log(1))[0].subject).toBe('Initial')
    await expect(adapter.prepare(['post.md'])).rejects.toBeInstanceOf(GitAdapterError)
  })

  it('isolates settings in single-line JSON across HEAD, the index and the working tree', async () => {
    const data = path.join(root, 'blog')
    const file = path.join(data, MANIFEST_PATH)
    await fs.mkdir(path.dirname(file), { recursive: true })
    const write = (title: string, tag: string) => fs.writeFile(file, JSON.stringify({
      version: 1, blog: { title, extra: true }, posts: [], extension: tag,
    }))
    await write('Before', 'original')
    git('add', '.')
    git('commit', '-qm', 'Add blog')
    await write('Before', 'staged')
    await fs.writeFile(path.join(root, 'post.md'), 'staged post')
    git('add', '.')
    await write('After', 'local')
    const adapter = await GitAdapter.open(data)
    const repository = await openFileSystemRepository({ dataDir: data })
    const snapshot = await repository.readManifest()
    const { commit } = await prepareBlogCommit(adapter, snapshot)
    expect(await commit(snapshot, 'Settings')).toMatchObject({ state: 'committed', paths: [MANIFEST_PATH] })
    const blog = { title: 'After', extra: true }
    expect(JSON.parse(git('show', 'HEAD:blog/' + MANIFEST_PATH))).toMatchObject({ blog, extension: 'original' })
    expect(JSON.parse(git('show', ':blog/' + MANIFEST_PATH))).toMatchObject({ blog, extension: 'staged' })
    expect(await repository.readManifest()).toEqual(snapshot)
    expect(git('show', 'HEAD:post.md')).toBe('before')
    expect(git('show', ':post.md')).toBe('staged post')
    expect((await prepareBlogCommit(adapter, snapshot)).plan.settingsChanged).toBe(false)
  })

  it('protects staged settings, rechecks icon bytes and releases the index after failed commits', async () => {
    await fs.mkdir(path.join(root, '@albaz'))
    const icon = path.join(root, 'logo.svg')
    const write = (title: string) => fs.writeFile(path.join(root, MANIFEST_PATH), JSON.stringify({
      version: 1, blog: { title, favicon: 'logo.svg' }, posts: [],
    }))
    await write('Before')
    git('add', '.')
    git('commit', '-qm', 'Initial manifest')
    const head = git('rev-parse', 'HEAD')
    const adapter = await GitAdapter.open(root)
    const repository = await openFileSystemRepository({ dataDir: root })
    await write('Staged')
    git('add', MANIFEST_PATH)
    await write('Local')
    await fs.writeFile(icon, 'v1')
    const snapshot = await repository.readManifest()
    const attempt = async () => (await prepareBlogCommit(adapter, snapshot)).commit(snapshot, 'Update')
    await expect(attempt()).rejects.toMatchObject({ code: 'git_version_required' })
    expect(JSON.parse(git('show', ':' + MANIFEST_PATH)).blog.title).toBe('Staged')
    git('restore', '--staged', MANIFEST_PATH)
    const reviewed = await prepareBlogCommit(adapter, snapshot)
    await fs.writeFile(icon, 'v2')
    await expect(reviewed.commit(snapshot, 'Update')).rejects.toMatchObject({ code: 'git_commit_plan_stale' })
    const hook = path.join(root, '.git/hooks/pre-commit')
    await fs.mkdir(path.dirname(hook), { recursive: true })
    await fs.writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    await expect(attempt()).rejects.toMatchObject({ code: 'git_failed' })
    expect(git('rev-parse', 'HEAD')).toBe(head)
    expect(git('diff', '--cached')).toBe('')
    await fs.unlink(hook)
    expect(await attempt()).toMatchObject({ paths: [MANIFEST_PATH, 'logo.svg'] })
    expect(git('show', 'HEAD:logo.svg')).toBe('v2')
  })

  it('groups historical file and metadata changes by stable ID, including moves', async () => {
    const data = path.join(root, 'blog')
    const manifest = path.join(data, MANIFEST_PATH)
    await fs.mkdir(path.dirname(manifest), { recursive: true })
    const post = (id: string, file: string) => ({ id, title: id, summary: '', tags: [], route: { path: id },
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', content: { path: file, mediaType: 'text/markdown' } })
    const write = (...posts: ReturnType<typeof post>[]) => fs.writeFile(manifest, JSON.stringify({ version: 1, blog: { title: 'Test' }, posts }))
    const first = post('first', 'one.md')
    const second = post('second', 'two.md')
    await fs.writeFile(path.join(data, 'one.md'), 'original one\n')
    await fs.writeFile(path.join(data, 'two.md'), 'original two\n')
    await write(first, second)
    git('add', '.')
    git('commit', '-qm', 'Add posts')
    const created = git('rev-parse', 'HEAD')
    await fs.rename(path.join(data, 'one.md'), path.join(data, 'moved.md'))
    await fs.writeFile(path.join(data, 'two.md'), 'edited two\n')
    await fs.writeFile(path.join(root, 'side.txt'), 'included in the push\n')
    await write({ ...first, route: { path: 'renamed' }, content: { ...first.content, path: 'moved.md' } }, second)
    git('add', '.')
    git('commit', '-qm', 'Edit both')
    const edited = git('rev-parse', 'HEAD')
    const adapter = await GitAdapter.open(data)
    expect((await adapter.commitChanges(created)).posts.map(post => post.id)).toEqual(['first', 'second'])
    const { posts, otherFiles, manifest: manifestChange } = await adapter.commitChanges(edited)
    expect(posts).toMatchObject([
      { id: 'first', before: { route: { path: 'first' } }, after: { route: { path: 'renamed' } }, metadataChanged: true, files: [
        { path: 'blog/one.md', kind: 'removed' }, { path: 'blog/moved.md', kind: 'added' },
      ] },
      { id: 'second', metadataChanged: false, files: [{ path: 'blog/two.md', kind: 'modified' }] },
    ])
    expect(otherFiles).toEqual([{ path: 'side.txt', kind: 'added' }])
    expect(manifestChange).toEqual({ path: `blog/${MANIFEST_PATH}`, kind: 'modified' })
    expect(await adapter.changedPostCount(edited, created)).toBe(2)
    expect(await adapter.changedPostCount(edited)).toBe(2)
    await fs.writeFile(path.join(data, 'two.md'), 'not part of the commit\n')
    expect(await adapter.commitPatch(edited, 'blog/two.md')).toContain('-original two\n+edited two')
    expect(await adapter.commitPatch(edited, 'side.txt')).toContain('+included in the push')
    expect(await adapter.postCommits('second', [edited, created, git('rev-list', '--max-parents=0', 'HEAD')])).toEqual([edited, created])
    expect(await adapter.commitPatch(git('rev-list', '--max-parents=0', 'HEAD'), 'post.md')).toContain('+before')
    await fs.rename(path.join(data, 'moved.md'), path.join(data, 'one.md'))
    await fs.writeFile(path.join(data, 'two.md'), 'original two\n')
    await write(first, second)
    git('add', '.')
    git('commit', '-qm', 'Restore both posts')
    expect(await adapter.changedPostCount(git('rev-parse', 'HEAD'), created)).toBe(0)
  })
})
