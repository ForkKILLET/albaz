import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  ContentAlreadyExistsError,
  ManifestValidationError,
  RevisionConflictError,
  WriteLockedError,
  openFileSystemAdmin,
} from '../src/index'

const INITIAL_TIME = '2026-07-20T00:00:00.000Z'
const WRITE_TIME = '2026-07-23T06:00:00.000Z'

const initialPost = () => ({
  id: 'existing-id',
  route: {
    path: 'notes/existing',
    routeExtension: true,
  },
  title: 'Existing',
  summary: 'Before',
  createdAt: INITIAL_TIME,
  updatedAt: INITIAL_TIME,
  tags: ['old'],
  content: {
    path: 'content/existing.md',
    mediaType: 'text/markdown',
    contentExtension: true,
  },
  postExtension: true,
})

const initialManifest = () => ({
  version: 1,
  blog: {
    title: 'Admin Test',
    blogExtension: true,
  },
  posts: [initialPost()],
  rootExtension: true,
})

describe('filesystem admin mutations', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-mutations-'))
    await fs.mkdir(path.join(tempDir, '@albaz'), { recursive: true })
    await fs.mkdir(path.join(tempDir, 'content'), { recursive: true })
    await fs.writeFile(
      path.join(tempDir, '@albaz/index.json'),
      `${JSON.stringify(initialManifest(), null, 2)}\n`,
    )
    await fs.writeFile(path.join(tempDir, 'content/existing.md'), '# Existing\n')
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  const openAdmin = () => openFileSystemAdmin({
    dataDir: tempDir,
    now: () => new Date(WRITE_TIME),
    generateId: () => 'generated-id',
  })

  it('updates blog metadata while preserving manifest extensions', async () => {
    const admin = await openAdmin()
    const before = await admin.getSnapshot()
    const result = await admin.updateBlog({
      expectedManifestRevision: before.revision,
      title: 'Renamed',
    })

    expect(result).toMatchObject({
      changes: [{ path: '@albaz/index.json', kind: 'modified' }],
    })
    const after = await admin.getSnapshot()
    expect(after.revision).toBe(result.manifestRevision)
    expect(after.manifest).toMatchObject({
      blog: { title: 'Renamed', blogExtension: true },
      rootExtension: true,
      posts: [{
        postExtension: true,
        route: { routeExtension: true },
        content: { contentExtension: true },
      }],
    })
  })

  it('sets and removes the optional HTML footer', async () => {
    const admin = await openAdmin()
    const before = await admin.getSnapshot()
    const added = await admin.updateBlog({
      expectedManifestRevision: before.revision,
      footer: {
        html: '<p>© Example · ICP 123</p>',
      },
    })

    expect((await admin.getSnapshot()).manifest.blog.footer).toEqual({
      html: '<p>© Example · ICP 123</p>',
    })

    const removed = await admin.updateBlog({
      expectedManifestRevision: added.manifestRevision,
      footer: null,
    })
    expect(removed.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
    ])
    expect((await admin.getSnapshot()).manifest.blog).not.toHaveProperty('footer')
  })

  it('creates, updates, and removes a post without coupling route and content paths', async () => {
    const admin = await openAdmin()
    const beforeCreate = await admin.getSnapshot()
    const created = await admin.createPost({
      expectedManifestRevision: beforeCreate.revision,
      title: 'Created',
      summary: 'New post',
      tags: ['new'],
      routePath: 'journal/created',
      content: {
        path: 'entries/generated.md',
        mediaType: 'text/markdown',
        text: '# Created\n',
      },
    })

    expect(created).toMatchObject({
      id: 'generated-id',
      changes: [
        { path: '@albaz/index.json', kind: 'modified' },
        { path: 'entries/generated.md', kind: 'created' },
      ],
    })
    const createdPost = await admin.getPost(created.id)
    expect(createdPost).toMatchObject({
      post: {
        id: 'generated-id',
        route: { path: 'journal/created' },
        content: {
          path: 'entries/generated.md',
          revision: createdPost.content.revision,
        },
        createdAt: WRITE_TIME,
        updatedAt: WRITE_TIME,
      },
      content: { text: '# Created\n' },
    })

    const updated = await admin.updatePost({
      id: created.id,
      expected: {
        manifestRevision: createdPost.manifestRevision,
        contentRevision: createdPost.content.revision,
      },
      patch: {
        title: 'Updated',
        routePath: 'writing/updated',
        content: {
          text: '<h1>Updated</h1>\n',
          mediaType: 'text/html',
        },
      },
    })
    expect(updated.changes).toEqual([
      { path: '@albaz/index.json', kind: 'modified' },
      { path: 'entries/generated.md', kind: 'modified' },
    ])

    const updatedPost = await admin.getPost(created.id)
    expect(updatedPost).toMatchObject({
      post: {
        route: { path: 'writing/updated' },
        title: 'Updated',
        updatedAt: WRITE_TIME,
        content: {
          path: 'entries/generated.md',
          mediaType: 'text/html',
          revision: updatedPost.content.revision,
        },
      },
      content: { text: '<h1>Updated</h1>\n' },
    })

    const removed = await admin.removePost({
      id: created.id,
      expectedManifestRevision: updatedPost.manifestRevision,
    })
    expect(removed.retainedContentPath).toBe('entries/generated.md')
    await expect(fs.readFile(
      path.join(tempDir, 'entries/generated.md'),
      'utf8',
    )).resolves.toBe('<h1>Updated</h1>\n')
    expect((await admin.getSnapshot()).manifest.posts).toHaveLength(1)
  })

  it('rejects stale revisions and leaves the newer data untouched', async () => {
    const admin = await openAdmin()
    const stale = await admin.getPost('existing-id')
    await admin.updateBlog({
      expectedManifestRevision: stale.manifestRevision,
      title: 'Newer title',
    })

    await expect(admin.updatePost({
      id: 'existing-id',
      expected: {
        manifestRevision: stale.manifestRevision,
        contentRevision: stale.content.revision,
      },
      patch: { title: 'Stale title' },
    })).rejects.toBeInstanceOf(RevisionConflictError)
    expect((await admin.getSnapshot()).manifest.blog.title).toBe('Newer title')
  })

  it('reports an unchanged content revision for a media-type-only update', async () => {
    const admin = await openAdmin()
    const before = await admin.getPost('existing-id')
    const result = await admin.updatePost({
      id: 'existing-id',
      expected: {
        manifestRevision: before.manifestRevision,
        contentRevision: before.content.revision,
      },
      patch: {
        content: {
          text: before.content.text,
          mediaType: 'text/html',
        },
      },
    })

    expect(result).toMatchObject({
      contentRevision: before.content.revision,
      changes: [{ path: '@albaz/index.json', kind: 'modified' }],
    })
    expect(result.changes).toHaveLength(1)
    expect((await admin.getPost('existing-id')).post.content.mediaType).toBe('text/html')
  })

  it('rejects a stale content revision independently of the manifest', async () => {
    const admin = await openAdmin()
    const stale = await admin.getPost('existing-id')
    await fs.writeFile(path.join(tempDir, 'content/existing.md'), '# External edit\n')

    await expect(admin.updatePost({
      id: 'existing-id',
      expected: {
        manifestRevision: stale.manifestRevision,
        contentRevision: stale.content.revision,
      },
      patch: { content: { text: '# Admin edit\n' } },
    })).rejects.toMatchObject({
      name: RevisionConflictError.name,
      resource: 'content',
    })
    await expect(fs.readFile(
      path.join(tempDir, 'content/existing.md'),
      'utf8',
    )).resolves.toBe('# External edit\n')
  })

  it('enforces route/content uniqueness before writing', async () => {
    const admin = await openAdmin()
    const before = await admin.getSnapshot()

    await expect(admin.createPost({
      expectedManifestRevision: before.revision,
      title: 'Duplicate',
      summary: '',
      tags: [],
      routePath: 'notes/existing',
      content: {
        path: 'content/duplicate.md',
        mediaType: 'text/markdown',
        text: 'duplicate',
      },
    })).rejects.toBeInstanceOf(ManifestValidationError)
    await expect(fs.access(path.join(tempDir, 'content/duplicate.md'))).rejects.toThrow()
    expect((await admin.getSnapshot()).revision).toBe(before.revision)
  })

  it('does not overwrite an unreferenced content file', async () => {
    await fs.writeFile(path.join(tempDir, 'content/orphan.md'), 'keep me')
    const admin = await openAdmin()
    const before = await admin.getSnapshot()

    await expect(admin.createPost({
      expectedManifestRevision: before.revision,
      title: 'Collision',
      summary: '',
      tags: [],
      routePath: 'collision',
      content: {
        path: 'content/orphan.md',
        mediaType: 'text/markdown',
        text: 'replace me',
      },
    })).rejects.toBeInstanceOf(ContentAlreadyExistsError)
    await expect(fs.readFile(path.join(tempDir, 'content/orphan.md'), 'utf8'))
      .resolves.toBe('keep me')
    expect((await admin.getSnapshot()).revision).toBe(before.revision)
  })

  it('serializes writers with a data-root lock', async () => {
    await fs.mkdir(path.join(tempDir, '@albaz/.admin.lock'))
    const admin = await openAdmin()
    const before = await admin.getSnapshot()

    await expect(admin.updateBlog({
      expectedManifestRevision: before.revision,
      title: 'Blocked',
    })).rejects.toBeInstanceOf(WriteLockedError)
    expect((await admin.getSnapshot()).manifest.blog.title).toBe('Admin Test')
  })
})
