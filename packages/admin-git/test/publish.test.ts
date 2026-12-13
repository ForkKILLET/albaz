import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitAdapter, GitPublishAdapter } from '../src/index'

describe('Git publication', () => {
  let root: string
  let local: string
  let remote: string
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
  const configure = (cwd: string) => {
    git(cwd, 'config', 'user.name', 'Albaz Test')
    git(cwd, 'config', 'user.email', 'test@example.test')
    git(cwd, 'config', 'commit.gpgsign', 'false')
    git(cwd, 'config', 'core.hooksPath', path.join(root, 'hooks'))
  }
  const commit = async (cwd: string, text: string) => {
    await fs.writeFile(path.join(cwd, 'post.md'), text)
    git(cwd, 'add', 'post.md')
    git(cwd, 'commit', '-qm', text)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  const adapter = async () => new GitPublishAdapter(await GitAdapter.open(local))
  const head = () => git(remote, 'rev-parse', 'refs/heads/main')

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-publish-'))
    local = path.join(root, 'local')
    remote = path.join(root, 'remote.git')
    await fs.mkdir(local)
    await fs.mkdir(remote)
    git(remote, 'init', '--bare', '-q', '-b', 'main')
    git(local, 'init', '-q', '-b', 'main')
    configure(local)
    await commit(local, 'initial')
    git(local, 'remote', 'add', 'origin', remote)
    git(local, 'push', '-qu', 'origin', 'main')
  })
  afterEach(async () => fs.rm(root, { recursive: true, force: true }))

  it('plans without pushing, pushes the fixed commit and handles an unchanged target', async () => {
    const previous = head()
    const next = await commit(local, 'next')
    const publisher = await adapter()
    const plan = await publisher.plan()
    expect(plan).toMatchObject({ target: 'origin/main', revision: next, remoteRevision: previous, commits: [{ hash: next, subject: 'next' }] })
    expect(head()).toBe(previous)
    expect((await plan.reader.readContent('post.md')).text).toBe('next')
    await expect(publisher.publish(plan)).resolves.toEqual({ state: 'published', target: 'origin/main', revision: next })
    expect(head()).toBe(next)
    const unchanged = await publisher.plan()
    expect(unchanged.commits).toEqual([])
    expect((await publisher.publish(unchanged)).state).toBe('unchanged')
  })

  it('refuses uncommitted changes and stale local plans', async () => {
    const publisher = await adapter()
    const plan = await publisher.plan()
    await fs.writeFile(path.join(local, 'post.md'), 'dirty')
    await expect(publisher.pendingPostCount(AbortSignal.timeout(5000))).resolves.toBe(0)
    await expect(publisher.plan()).rejects.toMatchObject({ code: 'git_publish_dirty' })
    await commit(local, 'newer')
    await expect(publisher.publish(plan)).rejects.toMatchObject({ code: 'git_publish_plan_stale' })
    expect(head()).toBe(plan.revision)
  })

  it('reads the live branch head with a dirty worktree without fetching', async () => {
    const publisher = await adapter()
    const previous = head()
    const next = await commit(local, 'release candidate')
    git(local, 'push', '-q', 'origin', 'HEAD:refs/heads/release')
    // Advance the remote main directly, leaving the local tracking ref unchanged.
    git(remote, 'update-ref', 'refs/heads/main', next)
    await fs.writeFile(path.join(local, 'post.md'), 'dirty')
    await expect(publisher.remoteHead('upstream', AbortSignal.timeout(5000))).resolves.toEqual({ target: 'origin/main', revision: next, source: 'upstream' })
    expect(git(local, 'rev-parse', 'refs/remotes/origin/main')).toBe(previous)
    const configured = new GitPublishAdapter(publisher.repository, { remote: 'origin', branch: 'other' })
    await expect(configured.remoteHead('publication', AbortSignal.timeout(5000))).resolves.toEqual({ target: 'origin/other', revision: null, source: 'publication' })
    await expect(fs.stat(path.join(local, '.git/FETCH_HEAD'))).rejects.toHaveProperty('code', 'ENOENT')
  })

  it('refreshes the remote branch and refuses newer or divergent histories', async () => {
    const publisher = await adapter()
    const plan = await publisher.plan()
    const other = path.join(root, 'other')
    git(root, 'clone', '-q', remote, other)
    configure(other)
    const newer = await commit(other, 'remote edit')
    git(other, 'push', '-q', 'origin', 'main')
    await expect(publisher.pendingPostCount(AbortSignal.timeout(5000))).resolves.toBeNull()
    await expect(publisher.publish(plan)).rejects.toMatchObject({ code: 'git_publish_plan_stale' })
    await expect(publisher.plan()).rejects.toMatchObject({ code: 'git_publish_non_fast_forward' })
    await commit(local, 'local edit')
    await expect(publisher.pendingPostCount(AbortSignal.timeout(5000))).resolves.toBeNull()
    await expect(publisher.plan()).rejects.toMatchObject({ code: 'git_publish_non_fast_forward' })
    expect(head()).toBe(newer)
  })

  it('allows an explicit new branch but rejects an unknown remote', async () => {
    const repository = await GitAdapter.open(local)
    const publisher = new GitPublishAdapter(repository, { remote: 'origin', branch: 'release/blog' })
    const plan = await publisher.plan()
    expect(plan.remoteRevision).toBeNull()
    await publisher.publish(plan)
    expect(git(remote, 'rev-parse', 'refs/heads/release/blog')).toBe(plan.revision)
    await expect(new GitPublishAdapter(repository, { remote: 'missing' }).plan()).rejects.toMatchObject({ code: 'git_publish_target_invalid' })
  })
})
