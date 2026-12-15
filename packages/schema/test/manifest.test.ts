import { describe, expect, it } from 'vitest'

import {
  BlogManifest,
  MANIFEST_PATH,
  MANIFEST_VERSION,
  ManifestPostV1,
  ManifestV1,
  UnsupportedManifestVersionError,
  parseManifest,
} from '../src/index'

const NOW = '2026-01-02T03:04:05.000Z'

const createPostV1 = (overrides: Record<string, unknown> = {}) => ({
  id: 'hello-world',
  route: {
    path: 'posts/hello-world',
  },
  title: 'Hello World',
  summary: 'A test post',
  createdAt: NOW,
  updatedAt: '2026-01-03T04:05:06+08:00',
  tags: ['albaz'],
  content: {
    path: 'posts/hello-world.md',
    mediaType: 'text/markdown',
  },
  ...overrides,
})

const createAnotherPostV1 = (overrides: Record<string, unknown> = {}) => createPostV1({
  id: 'another-id',
  route: {
    path: 'posts/another-post',
  },
  content: {
    path: 'posts/another-post.md',
    mediaType: 'text/markdown',
  },
  ...overrides,
})

const createManifestV1 = (
  posts: readonly ReturnType<typeof createPostV1>[] = [createPostV1()],
) => ({
  version: 1,
  blog: { title: 'Test Blog' },
  posts,
})

describe('ManifestV1', () => {
  it.each(['icons/图 标.svg', '/favicon.ico', 'https://example.org/icon.png?v=2', 'http://localhost:3000/icon.svg'])('preserves favicon %s', favicon => {
    const blog = { title: 'Blog', favicon }
    expect(parseManifest({ ...createManifestV1(), blog }).manifest.blog).toEqual(blog)
  })

  it.each(['', '../icon.png', '/.git/config', '//other.test/icon.svg', 'https://', 'javascript:alert(1)', 'file:///icon.png'])('rejects invalid favicon %s', favicon => {
    expect(ManifestV1.safeParse({ ...createManifestV1(), blog: { title: 'Blog', favicon } }).success).toBe(false)
  })

  it('exports the current protocol identifiers', () => {
    expect(MANIFEST_PATH).toBe('@albaz/index.json')
    expect(MANIFEST_VERSION).toBe(1)
  })

  it('exports the wire post schema for writers', () => {
    expect(ManifestPostV1.parse(createPostV1())).toEqual(createPostV1())
  })

  it('accepts an optional SHA-256 content revision and rejects malformed values', () => {
    const revision = `sha256:${'a'.repeat(64)}`
    expect(ManifestPostV1.parse(createPostV1({
      content: {
        path: 'posts/hello-world.md',
        mediaType: 'text/markdown',
        revision,
      },
    })).content.revision).toBe(revision)

    expect(() => ManifestPostV1.parse(createPostV1({
      content: {
        path: 'posts/hello-world.md',
        mediaType: 'text/markdown',
        revision: 'sha256:not-a-digest',
      },
    }))).toThrow()
  })

  it('validates wire dates and normalizes them to Date values', () => {
    const input = createManifestV1()
    const wire = ManifestV1.parse(input)
    const parsed = parseManifest(input)

    expect(wire.posts[0]?.createdAt).toBe(NOW)
    expect(wire.posts[0]?.updatedAt).toBe('2026-01-03T04:05:06+08:00')
    expect(parsed.sourceVersion).toBe(1)
    expect(parsed.manifest).toEqual(BlogManifest.parse({
      blog: { title: 'Test Blog' },
      posts: [{
        ...createPostV1(),
        createdAt: new Date(NOW),
        updatedAt: new Date('2026-01-03T04:05:06+08:00'),
      }],
    }))
  })

  it('requires an explicit timezone in wire dates', () => {
    const input = createManifestV1([
      createPostV1({ createdAt: '2026-01-02T03:04:05' }),
    ])

    expect(() => ManifestV1.parse(input)).toThrow()
  })

  it('preserves extension fields at every v1 object level', () => {
    const input = {
      ...createManifestV1(),
      extensionAtRoot: { enabled: true },
      blog: {
        title: 'Test Blog',
        footer: {
          html: '<p>Custom footer</p>',
          extensionAtFooter: 'legal',
        },
        extensionAtBlog: 'custom-theme',
      },
      posts: [{
        ...createPostV1(),
        extensionAtPost: ['draft'],
        route: {
          path: 'posts/hello-world',
          extensionAtRoute: 'canonical',
        },
        content: {
          path: 'posts/hello-world.md',
          mediaType: 'text/markdown',
          extensionAtContent: { digest: 'abc123' },
        },
      }],
    }

    expect(ManifestV1.parse(input)).toEqual(input)
    expect(parseManifest(input).manifest).toMatchObject({
      extensionAtRoot: { enabled: true },
      blog: {
        footer: {
          html: '<p>Custom footer</p>',
          extensionAtFooter: 'legal',
        },
        extensionAtBlog: 'custom-theme',
      },
      posts: [{
        extensionAtPost: ['draft'],
        route: {
          extensionAtRoute: 'canonical',
        },
        content: {
          extensionAtContent: { digest: 'abc123' },
        },
      }],
    })
  })

  it.each([
    [
      'id',
      [createPostV1(), createAnotherPostV1({ id: 'hello-world' })],
      ['posts', 1, 'id'],
    ],
    [
      'route.path',
      [createPostV1(), createAnotherPostV1({
        route: { path: 'posts/hello-world' },
      })],
      ['posts', 1, 'route', 'path'],
    ],
    [
      'content.path',
      [createPostV1(), createAnotherPostV1({
        content: {
          path: 'posts/hello-world.md',
          mediaType: 'text/markdown',
        },
      })],
      ['posts', 1, 'content', 'path'],
    ],
  ] as const)('rejects duplicate post %s values', (field, posts, path) => {
    const result = ManifestV1.safeParse(createManifestV1(posts))

    expect(result.success).toBe(false)
    if (result.success) throw new Error('expected manifest validation to fail')
    expect(result.error.issues).toContainEqual(expect.objectContaining({
      message: expect.stringContaining(`duplicate post ${field}`),
      path,
    }))
  })

  it.each([
    '',
    '/leading',
    'trailing/',
    'double//segment',
    '.',
    '..',
    'nested/./post',
    'nested/../post',
    'windows\\post',
    'post?draft=true',
    'post#heading',
    'post\u0000name',
  ])('rejects unsafe route path %j', routePath => {
    expect(() => ManifestV1.parse(
      createManifestV1([createPostV1({ route: { path: routePath } })]),
    )).toThrow(/safe relative POSIX path/)
  })

  it.each([
    '',
    '/leading.md',
    'trailing.md/',
    'double//post.md',
    './post.md',
    '../post.md',
    'nested/../post.md',
    'windows\\post.md',
    'post.md?raw=true',
    'post.md#heading',
    'post\u007fname.md',
  ])('rejects unsafe content path %j', contentPath => {
    expect(() => ManifestV1.parse(createManifestV1([
      createPostV1({
        content: {
          path: contentPath,
          mediaType: 'text/markdown',
        },
      }),
    ]))).toThrow(/safe relative POSIX path/)
  })

  it('rejects unsupported and unversioned manifests', () => {
    expect(() => parseManifest({
      version: 2,
      posts: [],
    })).toThrow(UnsupportedManifestVersionError)
    expect(() => parseManifest({
      posts: [],
    })).toThrow(UnsupportedManifestVersionError)
  })

  it('normalizes the v1 shape emitted by the scaffold', () => {
    const parsed = parseManifest(createManifestV1([
      createPostV1({
        id: 'hello-world',
        route: {
          path: 'hello-world',
        },
        summary: 'My first post in Albaz',
        updatedAt: NOW,
        tags: ['albaz', 'test'],
        content: {
          path: 'hello-world.md',
          mediaType: 'text/markdown',
        },
      }),
    ]))

    expect(parsed.sourceVersion).toBe(1)
    expect(parsed.manifest.blog.title).toBe('Test Blog')
    expect(parsed.manifest.posts[0]).toEqual({
      id: 'hello-world',
      route: {
        path: 'hello-world',
      },
      title: 'Hello World',
      summary: 'My first post in Albaz',
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
      tags: ['albaz', 'test'],
      content: {
        path: 'hello-world.md',
        mediaType: 'text/markdown',
      },
    })
  })
})
