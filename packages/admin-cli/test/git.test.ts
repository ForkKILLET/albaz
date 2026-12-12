import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { revisionOf } from '@albaz/admin-core'

import { createAdminCli } from '../src/program'
import type { CreateAdminCliOptions } from '../src/program'
import { GitAdapter } from '@albaz/admin-git'

const now = '2026-07-30T00:00:00Z'

describe('Git-backed admin commands', () => {
  let root: string
  let data: string
  let output: string
  let cliOptions: CreateAdminCliOptions

  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trimEnd()
  const write = (file: string, text: string) => fs.writeFile(path.join(root, file), text)
  const run = async (...args: string[]) => {
    output = ''
    await createAdminCli({ ...cliOptions, io: { writeOutput: text => { output += text }, writeError: () => {} } }).parseAsync([
      'node', 'albaz-admin', '--data-dir', data, '--json', ...args,
    ])
    return JSON.parse(output)
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-git-'))
    cliOptions = {}
    data = path.join(root, 'blog')
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Albaz Test')
    git('config', 'user.email', 'test@example.test')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', path.join(root, '.git/hooks'))
    await fs.mkdir(path.join(data, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(data, 'notes'))
    const text = '# Hello\n'
    await write('blog/notes/hello.md', text)
    await write('blog/notes/other.md', '[Hello](hello.md)\n')
    await write('blog/@albaz/index.json', JSON.stringify({ version: 1, blog: { title: 'Before' }, posts: [
      { id: 'hello-id', route: { path: 'hello' }, title: 'Hello', summary: '', tags: [], createdAt: now, updatedAt: now, content: { path: 'notes/hello.md', mediaType: 'text/markdown', revision: revisionOf(text) } },
      { id: 'other-id', route: { path: 'other' }, title: 'Other', summary: '', tags: [], createdAt: now, updatedAt: now, content: { path: 'notes/other.md', mediaType: 'text/markdown', revision: revisionOf('[Hello](hello.md)\n') } },
    ] }, null, 2) + '\n')
    await write('outside.txt', 'original')
    git('add', '.')
    git('commit', '-qm', 'Initial blog')
  })

  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }) })

  it('commits only the exact mutation while preserving staged and unstaged unrelated files', async () => {
    await write('outside.txt', 'staged')
    git('add', 'outside.txt')
    await write('outside.txt', 'unstaged')
    await write('blog/unrelated.md', 'untouched')
    const result = await run('blog', 'set', 'title', 'After', '--commit')
    expect(result.gitCommit).toMatchObject({ state: 'committed', paths: ['@albaz/index.json'], message: 'albaz: update blog title' })
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe('blog/@albaz/index.json')
    expect(git('show', ':outside.txt')).toBe('staged')
    expect(await fs.readFile(path.join(root, 'outside.txt'), 'utf8')).toBe('unstaged')
    expect(git('status', '--porcelain')).toContain('?? blog/unrelated.md')
    const status = await run('status', '-g')
    expect(status.git).toMatchObject({ root, branch: 'main', clean: false, files: [{ path: 'unrelated.md', index: '?', worktree: '?' }] })
  })

  it('refuses dirty affected files before the mutation and keeps plain commands Git-free', async () => {
    const before = git('rev-parse', 'HEAD')
    await run('blog', 'set', 'title', 'Local edit')
    const manifest = await fs.readFile(path.join(data, '@albaz/index.json'), 'utf8')
    await expect(run('blog', 'set', 'title', 'Refused', '--commit')).rejects.toMatchObject({ code: 'git_dirty_paths' })
    expect(await fs.readFile(path.join(data, '@albaz/index.json'), 'utf8')).toBe(manifest)
    expect(git('rev-parse', 'HEAD')).toBe(before)
  })

  it('commits both synchronized external content and its manifest', async () => {
    await write('blog/notes/hello.md', '# Changed\n')
    await write('blog/notes/other.md', 'Unrelated external edit\n')
    const result = await run('post', 'sync', 'hello', '--message', 'Update hello')
    expect(result.gitCommit).toMatchObject({ state: 'committed', message: 'Update hello' })
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n')).toEqual(['blog/@albaz/index.json', 'blog/notes/hello.md'])
    expect(git('status', '--porcelain')).toBe(' M blog/notes/other.md')
  })

  it('uses routes in update commit messages even when the post is selected by ID', async () => {
    await run('post', 'update', '--id', 'hello-id', '--title', 'New title', '--commit')
    expect(git('log', '-1', '--format=%s')).toBe('albaz: update hello')
    await run('post', 'update', 'hello', '--route-path', 'guides/hello', '--commit')
    expect(git('log', '-1', '--format=%s')).toBe('albaz: update hello → guides/hello')
    await run('post', 'update', '--id', 'hello-id', '--title', 'Third title', '--message', 'Custom update')
    expect(git('log', '-1', '--format=%s')).toBe('Custom update')
  })

  it('honors configured auto-commit, explicit opt-out and no-op commands', async () => {
    cliOptions.resolveCommit = () => true
    const before = git('rev-parse', 'HEAD')
    const result = await run('blog', 'set', 'title', 'Before')
    expect(result.changes).toEqual([])
    expect(git('rev-parse', 'HEAD')).toBe(before)
    await run('blog', 'set', 'title', 'Configured')
    const committed = git('rev-parse', 'HEAD')
    expect(committed).not.toBe(before)
    await run('blog', 'set', 'title', 'Manual', '--no-commit')
    expect(git('rev-parse', 'HEAD')).toBe(committed)
    expect(git('status', '--porcelain')).toBe(' M blog/@albaz/index.json')
  })

  it('creates a new content file and refuses an ignored destination before writing', async () => {
    await write('source.md', '# New\n')
    const args = ['post', 'create', '--title', 'New', '--route-path', 'new', '--content-file', path.join(root, 'source.md'), '--media-type', 'text/markdown', '--commit']
    await write('.gitignore', 'blog/ignored.md\n')
    await expect(run(...args, '--content-path', 'ignored.md')).rejects.toMatchObject({ code: 'git_ignored_path' })
    await expect(fs.access(path.join(data, 'ignored.md'))).rejects.toThrow()
    const result = await run(...args, '--content-path', 'new.md')
    expect(result.gitCommit.paths.sort()).toEqual(['@albaz/index.json', 'new.md'])
    expect(git('status', '--porcelain')).toContain('?? source.md')
  })

  it('uses literal Git paths and reads upstream divergence from local refs', async () => {
    await write('blog/notes/[draft].md', 'draft')
    await write('blog/notes/d.md', 'other')
    git('add', '--', 'blog/notes')
    git('commit', '-qm', 'Drafts')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    git('config', 'remote.origin.url', 'https://example.test/repo')
    git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    git('branch', '--set-upstream-to=origin/main', 'main')
    const adapter = await GitAdapter.open(data)
    const expected = await adapter.prepare(['notes/[draft].md'])
    await write('blog/notes/[draft].md', 'updated draft')
    await write('blog/notes/d.md', 'unrelated change')
    await adapter.commit(['notes/[draft].md'], 'Literal path', expected)
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe('blog/notes/[draft].md')
    expect(await adapter.status()).toMatchObject({ upstream: 'origin/main', ahead: 1, behind: 0 })
  })

  it('commits moves, tracks stable-ID history and compares historical content', async () => {
    const base = git('rev-parse', 'HEAD')
    await run('post', 'move', 'hello', '--to', 'moved/hello.md', '--dry-run', '--commit')
    expect(git('rev-parse', 'HEAD')).toBe(base)
    const move = await run('post', 'move', 'hello', '--to', 'moved/hello.md', '--commit')
    expect(move.gitCommit.paths.sort()).toEqual(['@albaz/index.json', 'moved/hello.md', 'notes/hello.md', 'notes/other.md'])
    expect(git('status', '--porcelain')).toBe('')
    await run('post', 'update', 'hello', '--title', 'Renamed', '--commit')
    const history = await run('post', 'log', 'hello')
    expect(history.commits.map((entry: { subject: string }) => entry.subject)).toEqual(['albaz: update hello', 'albaz: move hello to moved/hello.md', 'Initial blog'])
    expect(history.commits[1].changes).toContain('content.path')
    const diff = await run('post', 'diff', 'hello', '--ref', base)
    expect(diff.remote.post.content.path).toBe('notes/hello.md')
    expect(diff.local.post.content.path).toBe('moved/hello.md')
    expect(diff.diff).toContain('Renamed')
    expect((await run('log', '--limit', '2')).commits).toHaveLength(2)
  })

  it('reports a failed Git commit without rolling back saved data', async () => {
    const before = git('rev-parse', 'HEAD')
    await fs.writeFile(path.join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    await expect(run('blog', 'set', 'title', 'Saved', '--commit')).rejects.toMatchObject({ code: 'git_commit_failed', result: { changes: [{ path: '@albaz/index.json', kind: 'modified' }] } })
    expect(git('rev-parse', 'HEAD')).toBe(before)
    expect(JSON.parse(await fs.readFile(path.join(data, '@albaz/index.json'), 'utf8')).blog.title).toBe('Saved')
  })

  it('commits editor changes and removes only the manifest reference on removal', async () => {
    cliOptions.editorRunner = async (_editor, file) => fs.writeFile(file, '# Edited\n')
    const result = await run('post', 'edit', 'hello', '--commit', '--no-pager')
    expect(result.gitCommit.paths.sort()).toEqual(['@albaz/index.json', 'notes/hello.md'])
    expect(result.diff).toContain('+# Edited')
    const removed = await run('post', 'remove', 'hello', '--commit')
    expect(removed.gitCommit.paths).toEqual(['@albaz/index.json'])
    expect(await fs.readFile(path.join(data, 'notes/hello.md'), 'utf8')).toBe('# Edited\n')
    const history = await run('post', 'log', '--id', 'hello-id')
    expect(history.commits[0].changes).toEqual(['removed'])
    expect(history.commits[1].changes).toContain('content.revision')
  })

  it('resolves symlinked data roots and does not need a network connection', async () => {
    const link = path.join(root, 'data-link')
    await fs.symlink(data, link)
    const adapter = await GitAdapter.open(link)
    expect(adapter.dataRoot).toBe(data)
    expect(await adapter.status()).toMatchObject({ branch: 'main', ahead: null, behind: null, clean: true })
    expect((await adapter.log(1))[0].subject).toBe('Initial blog')
  })
})
