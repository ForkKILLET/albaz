import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  TransactionRecoveryError,
  openFileSystemAdmin,
} from '../src/index'

const NOW = '2026-07-23T00:00:00.000Z'

const revisionOf = (content: string | Uint8Array): string =>
  `sha256:${createHash('sha256').update(content).digest('hex')}`

const manifest = (title: string) => ({
  version: 1,
  blog: { title },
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
})

const serialize = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

describe('filesystem transaction recovery', () => {
  let tempDir: string
  let manifestPath: string
  let contentPath: string
  let initialManifest: string
  const initialContent = '# Before\n'

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-recovery-'))
    manifestPath = path.join(tempDir, '@albaz/index.json')
    contentPath = path.join(tempDir, 'content/post.md')
    initialManifest = serialize(manifest('Initial'))
    await fs.mkdir(path.dirname(manifestPath), { recursive: true })
    await fs.mkdir(path.dirname(contentPath), { recursive: true })
    await fs.writeFile(manifestPath, initialManifest)
    await fs.writeFile(contentPath, initialContent)
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const writeUpdateJournal = async (
    id: string,
    nextManifest: string,
    nextContent: string,
  ): Promise<void> => {
    const transactionDir = path.join(tempDir, '@albaz/.transactions', id)
    await fs.mkdir(transactionDir, { recursive: true })
    await fs.writeFile(path.join(transactionDir, 'content.backup'), initialContent)
    await fs.writeFile(path.join(transactionDir, 'transaction.json'), `${JSON.stringify({
      version: 1,
      id,
      manifest: {
        path: '@albaz/index.json',
        stagedPath: `@albaz/.index.json.albaz-${id}.tmp`,
        expectedRevision: revisionOf(initialManifest),
        nextRevision: revisionOf(nextManifest),
      },
      content: {
        path: 'content/post.md',
        stagedPath: `content/.post.md.albaz-${id}.tmp`,
        backupPath: `@albaz/.transactions/${id}/content.backup`,
        expectedRevision: revisionOf(initialContent),
        nextRevision: revisionOf(nextContent),
        operation: 'update',
      },
    }, null, 2)}\n`)
  }

  it('rolls content back when a process died before the manifest commit', async () => {
    const id = 'dead-update'
    const nextManifest = serialize(manifest('Planned'))
    const nextContent = '# Partially updated\n'
    await writeUpdateJournal(id, nextManifest, nextContent)
    await fs.writeFile(contentPath, nextContent)
    await fs.writeFile(
      path.join(tempDir, '@albaz', `.index.json.albaz-${id}.tmp`),
      nextManifest,
    )
    await fs.writeFile(
      path.join(tempDir, 'content', `.post.md.albaz-${id}.tmp`),
      nextContent,
    )
    await fs.writeFile(path.join(tempDir, '@albaz/.admin.lock'), JSON.stringify({
      version: 1,
      id: 'stale-lock',
      hostname: os.hostname(),
      pid: 2_147_483_647,
    }))

    const admin = await openFileSystemAdmin({ dataDir: tempDir })

    await expect(fs.readFile(contentPath, 'utf8')).resolves.toBe(initialContent)
    expect((await admin.getSnapshot()).manifest.blog.title).toBe('Initial')
    await expect(fs.access(path.join(tempDir, '@albaz/.transactions'))).rejects.toThrow()
    await expect(fs.access(path.join(tempDir, '@albaz/.admin.lock'))).rejects.toThrow()
    await expect(fs.access(
      path.join(tempDir, '@albaz', `.index.json.albaz-${id}.tmp`),
    )).rejects.toThrow()
    await expect(fs.access(
      path.join(tempDir, 'content', `.post.md.albaz-${id}.tmp`),
    )).rejects.toThrow()
  })

  it('keeps committed files and only cleans the leftover journal', async () => {
    const id = 'committed-update'
    const nextManifest = serialize(manifest('Committed'))
    const nextContent = '# Committed\n'
    await writeUpdateJournal(id, nextManifest, nextContent)
    await fs.writeFile(manifestPath, nextManifest)
    await fs.writeFile(contentPath, nextContent)

    const admin = await openFileSystemAdmin({ dataDir: tempDir })

    expect((await admin.getSnapshot()).manifest.blog.title).toBe('Committed')
    await expect(fs.readFile(contentPath, 'utf8')).resolves.toBe(nextContent)
    await expect(fs.access(path.join(tempDir, '@albaz/.transactions'))).rejects.toThrow()
  })

  it('removes newly-created content when its manifest was not committed', async () => {
    const id = 'dead-create'
    const newContentPath = path.join(tempDir, 'content/new.md')
    const nextManifest = serialize({
      ...manifest('Initial'),
      posts: [
        ...manifest('Initial').posts,
        {
          ...manifest('Initial').posts[0],
          id: 'new-id',
          route: { path: 'new' },
          content: { path: 'content/new.md', mediaType: 'text/markdown' },
        },
      ],
    })
    const nextContent = '# New but uncommitted\n'
    const transactionDir = path.join(tempDir, '@albaz/.transactions', id)
    await fs.mkdir(transactionDir, { recursive: true })
    await fs.writeFile(path.join(transactionDir, 'transaction.json'), `${JSON.stringify({
      version: 1,
      id,
      manifest: {
        path: '@albaz/index.json',
        stagedPath: `@albaz/.index.json.albaz-${id}.tmp`,
        expectedRevision: revisionOf(initialManifest),
        nextRevision: revisionOf(nextManifest),
      },
      content: {
        path: 'content/new.md',
        stagedPath: `content/.new.md.albaz-${id}.tmp`,
        expectedRevision: null,
        nextRevision: revisionOf(nextContent),
        operation: 'create',
      },
    }, null, 2)}\n`)
    await fs.writeFile(newContentPath, nextContent)

    const admin = await openFileSystemAdmin({ dataDir: tempDir })

    expect((await admin.getSnapshot()).manifest.posts).toHaveLength(1)
    await expect(fs.access(newContentPath)).rejects.toThrow()
    await expect(fs.access(path.join(tempDir, '@albaz/.transactions'))).rejects.toThrow()
  })

  it('refuses recovery when neither manifest revision is present', async () => {
    const id = 'conflicted-update'
    const nextManifest = serialize(manifest('Planned'))
    const nextContent = '# Planned\n'
    await writeUpdateJournal(id, nextManifest, nextContent)
    await fs.writeFile(manifestPath, serialize(manifest('External edit')))
    await fs.writeFile(contentPath, nextContent)

    await expect(openFileSystemAdmin({ dataDir: tempDir }))
      .rejects.toBeInstanceOf(TransactionRecoveryError)
    await expect(fs.access(
      path.join(tempDir, '@albaz/.transactions', id, 'transaction.json'),
    )).resolves.toBeUndefined()
    expect(JSON.parse(await fs.readFile(manifestPath, 'utf8')).blog.title)
      .toBe('External edit')
  })

  it.each([false, true])('recovers a multi-file move (committed=%s)', async committed => {
    const id = 'move'
    const dir = path.join(tempDir, '@albaz/.transactions', id)
    const newPath = path.join(tempDir, 'content/new.md')
    const nextManifest = serialize(manifest('Moved'))
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, '1.backup'), initialContent)
    await fs.writeFile(path.join(dir, 'transaction.json'), JSON.stringify({
      version: 2, id,
      manifest: { path: '@albaz/index.json', stagedPath: '@albaz/.index.json.albaz-move.tmp', expectedRevision: revisionOf(initialManifest), nextRevision: revisionOf(nextManifest) },
      contents: [
        { path: 'content/new.md', stagedPath: 'content/.new.md.albaz-move.tmp', expectedRevision: null, nextRevision: revisionOf(initialContent), operation: 'create' },
        { path: 'content/post.md', stagedPath: 'content/.post.md.albaz-move.tmp', expectedRevision: revisionOf(initialContent), nextRevision: null, operation: 'delete', backupPath: '@albaz/.transactions/move/1.backup', mode: 0o644 },
      ],
    }))
    await fs.writeFile(newPath, initialContent)
    await fs.unlink(contentPath)
    if (committed) await fs.writeFile(manifestPath, nextManifest)
    await openFileSystemAdmin({ dataDir: tempDir })
    await expect(fs.readFile(committed ? newPath : contentPath, 'utf8')).resolves.toBe(initialContent)
    await expect(fs.access(committed ? contentPath : newPath)).rejects.toThrow()
    await expect(fs.access(dir)).rejects.toThrow()
  })

  it('does not create lock or transaction files during an ordinary read-only open', async () => {
    const before = await fs.readdir(path.join(tempDir, '@albaz'))
    const admin = await openFileSystemAdmin({ dataDir: tempDir })
    await admin.getSnapshot()
    const after = await fs.readdir(path.join(tempDir, '@albaz'))

    expect(after).toEqual(before)
  })
})
