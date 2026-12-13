import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitAdapter, GitAdapterError } from '../src/index'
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

  it('reads fixed commits independently of the current worktree', async () => {
    const adapter = await GitAdapter.open(root)
    const reader = await adapter.reader('HEAD')
    await fs.writeFile(path.join(root, 'post.md'), 'after')
    expect((await reader.readContent('post.md')).text).toBe('before')
    expect((await adapter.status()).clean).toBe(false)
    expect((await adapter.log(1))[0].subject).toBe('Initial')
    await expect(adapter.prepare(['post.md'])).rejects.toBeInstanceOf(GitAdapterError)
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
