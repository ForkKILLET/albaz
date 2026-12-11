import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitAdapter, GitAdapterError } from '../src/index'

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
})
