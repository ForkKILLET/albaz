import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AdminCliIo } from '../src/context'
import { createAdminCli } from '../src/program'

const INITIAL_TIME = '2026-07-23T00:00:00.000Z'

describe('admin CLI content synchronization', () => {
  let tempDir: string
  let output: string
  let io: AdminCliIo

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-cli-sync-'))
    output = ''
    io = {
      writeOutput: text => { output += text },
      writeError: () => {},
    }
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, '@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'CLI Sync' },
        posts: [{
          id: 'post-id',
          route: { path: 'notes/hello' },
          title: 'Hello',
          summary: '',
          createdAt: INITIAL_TIME,
          updatedAt: INITIAL_TIME,
          tags: [],
          content: {
            path: 'content/hello.md',
            mediaType: 'text/markdown',
          },
        }],
      }, null, 2)}\n`,
    )
    await fs.writeFile(path.join(tempDir, 'content/hello.md'), '# Hello\n')
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const runJson = async (...args: string[]): Promise<Record<string, unknown>> => {
    output = ''
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      '--json',
      ...args,
    ])
    return JSON.parse(output) as Record<string, unknown>
  }

  it('shows status and initializes all content revisions idempotently', async () => {
    await expect(runJson('status')).resolves.toMatchObject({
      clean: false,
      posts: [{
        id: 'post-id',
        routePath: 'notes/hello',
        state: 'uninitialized',
      }],
    })

    const initialized = await runJson('sync')
    expect(initialized).toMatchObject({
      changes: [{ path: '@albaz/index.json', kind: 'modified' }],
      posts: [{
        id: 'post-id',
        state: 'initialized',
      }],
    })
    const manifest = JSON.parse(
      await fs.readFile(path.join(tempDir, '@albaz/index.json'), 'utf8'),
    ) as {
      posts: Array<{
        updatedAt: string
        content: { revision?: string }
      }>
    }
    expect(manifest.posts[0]?.updatedAt).toBe(INITIAL_TIME)
    expect(manifest.posts[0]?.content.revision).toMatch(/^sha256:/)

    await expect(runJson('sync')).resolves.toMatchObject({
      manifestRevision: initialized.manifestRevision,
      changes: [],
      posts: [{ state: 'clean' }],
    })
  })

  it('syncs an externally edited post by route or stable id', async () => {
    await runJson('sync')
    await fs.writeFile(path.join(tempDir, 'content/hello.md'), '# Changed\n')

    await expect(runJson('status')).resolves.toMatchObject({
      clean: false,
      posts: [{ state: 'modified' }],
    })
    await expect(runJson(
      'post', 'sync', 'notes/hello',
    )).resolves.toMatchObject({
      posts: [{
        id: 'post-id',
        state: 'updated',
      }],
    })
    await expect(runJson(
      'post', 'sync', '--id', 'post-id',
    )).resolves.toMatchObject({
      changes: [],
      posts: [{ state: 'clean' }],
    })
  })

  it('formats pending status and synchronization for people', async () => {
    output = ''
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'status',
    ])
    expect(output).toMatch(
      /^Content: changes pending\nPosts: 1\nPending: 1\n/,
    )
    expect(output).toContain('State: uninitialized')

    output = ''
    await createAdminCli({ io }).parseAsync([
      'node',
      'albaz-admin',
      '--data-dir', tempDir,
      'sync',
    ])
    expect(output).toContain('Content synchronized: 1')
    expect(output).toContain('notes/hello: initialized')
  })
})
