import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  ManifestValidationError,
  PathOutsideDataRootError,
  PostNotFoundError,
  openFileSystemAdmin,
} from '../src/index'

const NOW = '2026-07-23T00:00:00.000Z'

const createPost = (overrides: Record<string, unknown> = {}) => ({
  id: 'life/hello.md',
  route: {
    path: 'notes/hello',
  },
  title: 'Hello',
  summary: '',
  createdAt: NOW,
  updatedAt: NOW,
  tags: ['test'],
  content: {
    path: 'content/hello.md',
    mediaType: 'text/markdown',
  },
  extensionAtPost: { draft: false },
  ...overrides,
})

const createManifest = (posts = [createPost()]) => ({
  version: 1,
  blog: {
    title: 'Admin Test',
    extensionAtBlog: 'preserved',
  },
  posts,
  extensionAtRoot: { theme: 'test' },
})

describe('read-only filesystem admin', () => {
  let tempDir: string
  const extraTempDirs: string[] = []

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-core-'))
  })

  afterEach(async () => {
    await Promise.all([
      fs.rm(tempDir, { recursive: true, force: true }),
      ...extraTempDirs.map(dir => fs.rm(dir, { recursive: true, force: true })),
    ])
  })

  const writeManifest = async (manifest: unknown): Promise<void> => {
    const manifestFile = path.join(tempDir, '@albaz/index.json')
    await fs.mkdir(path.dirname(manifestFile), { recursive: true })
    await fs.writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
  }

  const writeContent = async (relativePath: string, content: string): Promise<void> => {
    const contentFile = path.join(tempDir, ...relativePath.split('/'))
    await fs.mkdir(path.dirname(contentFile), { recursive: true })
    await fs.writeFile(contentFile, content)
  }

  it('reads snapshots and path-like post ids without losing extensions', async () => {
    await writeManifest(createManifest())
    await writeContent('content/hello.md', '# Hello')

    const admin = await openFileSystemAdmin({ dataDir: tempDir })
    const snapshot = await admin.getSnapshot()
    const post = await admin.getPost('life/hello.md')

    expect(snapshot.revision).toMatch(/^sha256:[a-f0-9]{64}$/)
    expect(snapshot.manifest).toMatchObject({
      extensionAtRoot: { theme: 'test' },
      blog: { extensionAtBlog: 'preserved' },
      posts: [{ extensionAtPost: { draft: false } }],
    })
    expect(post).toMatchObject({
      post: {
        id: 'life/hello.md',
        route: { path: 'notes/hello' },
        content: { path: 'content/hello.md' },
      },
      manifestRevision: snapshot.revision,
      content: {
        text: '# Hello',
      },
    })
    expect(post.content.revision).toMatch(/^sha256:[a-f0-9]{64}$/)
    await expect(admin.getPost('missing')).rejects.toBeInstanceOf(PostNotFoundError)
  })

  it('reports empty and missing content without throwing', async () => {
    await writeManifest(createManifest([
      createPost(),
      createPost({
        id: 'empty',
        route: { path: 'empty' },
        content: {
          path: 'content/empty.html',
          mediaType: 'text/html',
        },
      }),
    ]))
    await writeContent('content/empty.html', '   ')

    const admin = await openFileSystemAdmin({ dataDir: tempDir })
    const report = await admin.validate()

    expect(report.valid).toBe(false)
    expect(report.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'content_missing',
        postId: 'life/hello.md',
      }),
      expect.objectContaining({
        code: 'content_empty',
        severity: 'warning',
        postId: 'empty',
      }),
    ]))
  })

  it('returns manifest schema issues from validation and throws on reads', async () => {
    await writeManifest(createManifest([
      createPost(),
      createPost({
        id: 'another',
        route: { path: 'another' },
      }),
    ]))

    const admin = await openFileSystemAdmin({ dataDir: tempDir })

    await expect(admin.getSnapshot()).rejects.toBeInstanceOf(ManifestValidationError)
    await expect(admin.validate()).resolves.toMatchObject({
      valid: false,
      issues: [expect.objectContaining({
        code: 'manifest_invalid',
        path: 'posts.1.content.path',
      })],
    })
  })

  it('rejects content symlinks that escape the canonical data root', async () => {
    await writeManifest(createManifest())
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-admin-outside-'))
    extraTempDirs.push(outsideDir)
    const outsideFile = path.join(outsideDir, 'hello.md')
    await fs.writeFile(outsideFile, '# Outside')
    const contentDir = path.join(tempDir, 'content')
    await fs.mkdir(contentDir, { recursive: true })
    await fs.symlink(outsideFile, path.join(contentDir, 'hello.md'))

    const admin = await openFileSystemAdmin({ dataDir: tempDir })

    await expect(admin.getPost('life/hello.md'))
      .rejects.toBeInstanceOf(PathOutsideDataRootError)
    await expect(admin.validate()).resolves.toMatchObject({
      valid: false,
      issues: [expect.objectContaining({
        code: 'content_outside_data_root',
        postId: 'life/hello.md',
      })],
    })
  })
})
