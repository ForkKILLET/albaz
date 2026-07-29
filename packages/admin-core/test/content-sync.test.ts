import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { openFileSystemAdmin } from '../src/index'

const INITIAL_TIME = '2026-07-20T00:00:00.000Z'
const SYNC_TIME = '2026-07-30T06:00:00.000Z'

describe('post content synchronization', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-content-sync-'))
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, '@albaz/index.json'),
      `${JSON.stringify({
        version: 1,
        blog: { title: 'Sync Test' },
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

  const openAdmin = () => openFileSystemAdmin({
    dataDir: tempDir,
    now: () => new Date(SYNC_TIME),
  })

  it('initializes a missing revision without changing updatedAt and is idempotent', async () => {
    const admin = await openAdmin()
    const before = await admin.getSnapshot()

    await expect(admin.getContentStatus()).resolves.toMatchObject({
      clean: false,
      manifestRevision: before.revision,
      posts: [{
        id: 'post-id',
        state: 'uninitialized',
        recordedRevision: null,
        actualRevision: expect.stringMatching(/^sha256:/),
      }],
    })

    const initialized = await admin.syncContent({
      expectedManifestRevision: before.revision,
    })
    expect(initialized).toMatchObject({
      changes: [{ path: '@albaz/index.json', kind: 'modified' }],
      posts: [{
        id: 'post-id',
        state: 'initialized',
        previousRevision: null,
        revision: expect.stringMatching(/^sha256:/),
      }],
    })

    const after = await admin.getPost('post-id')
    expect(after.post.updatedAt).toBe(INITIAL_TIME)
    expect(after.post.content.revision).toBe(after.content.revision)
    await expect(admin.getContentStatus()).resolves.toMatchObject({
      clean: true,
      posts: [{ state: 'clean' }],
    })

    const unchanged = await admin.syncContent({
      expectedManifestRevision: initialized.manifestRevision,
    })
    expect(unchanged.manifestRevision).toBe(initialized.manifestRevision)
    expect(unchanged.changes).toEqual([])
    expect(unchanged.posts).toEqual([
      expect.objectContaining({ id: 'post-id', state: 'clean' }),
    ])
  })

  it('detects an external edit and acknowledges it with a new timestamp', async () => {
    const admin = await openAdmin()
    const before = await admin.getSnapshot()
    const initialized = await admin.syncContent({
      expectedManifestRevision: before.revision,
    })
    await fs.writeFile(path.join(tempDir, 'content/hello.md'), '# Changed\n')

    await expect(admin.getContentStatus()).resolves.toMatchObject({
      clean: false,
      posts: [{
        id: 'post-id',
        state: 'modified',
        recordedRevision: expect.stringMatching(/^sha256:/),
        actualRevision: expect.stringMatching(/^sha256:/),
      }],
    })
    await expect(admin.validate()).resolves.toMatchObject({
      valid: true,
      issues: [expect.objectContaining({
        severity: 'warning',
        code: 'content_revision_mismatch',
        postId: 'post-id',
      })],
    })

    const synced = await admin.syncContent({
      expectedManifestRevision: initialized.manifestRevision,
      ids: ['post-id'],
    })
    expect(synced.posts).toEqual([
      expect.objectContaining({ id: 'post-id', state: 'updated' }),
    ])
    const after = await admin.getPost('post-id')
    expect(after.post.updatedAt).toBe(SYNC_TIME)
    expect(after.post.content.revision).toBe(after.content.revision)
    expect(after.content.text).toBe('# Changed\n')
  })
})
