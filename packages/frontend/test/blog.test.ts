import { beforeEach, describe, expect, it, vi } from 'vitest'

import { UnsupportedManifestVersionError } from '@albaz/schema'
import { PostStore } from '../src/stores/blog'
import { Fetcher } from '../src/stores/fetcher'

const postDates = {
  createdAt: '2026-07-01T10:00:00.000Z',
  updatedAt: '2026-07-02T10:00:00.000Z',
}

describe('PostStore', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves only data-relative favicons against the data endpoint', () => {
    const store = new PostStore(new Fetcher('https://example.test/data/'))
    expect(store.resolveFavicon('icons/my icon.svg')).toBe('https://example.test/data/icons/my%20icon.svg')
    expect(store.resolveFavicon('/favicon.ico')).toBe('/favicon.ico')
    expect(store.resolveFavicon('https://cdn.test/icon.png?v=2')).toBe('https://cdn.test/icon.png?v=2')
  })

  it('resolves a v1 route path to its independent content path and caches by id', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        version: 1,
        blog: {
          title: 'Versioned blog',
          footer: {
            html: '<p>Legal notice</p>',
          },
        },
        posts: [{
          id: 'post-1',
          route: { path: 'notes/hello' },
          title: 'Hello',
          summary: 'A post',
          ...postDates,
          tags: ['test'],
          content: {
            path: 'articles/a title 1.md',
            mediaType: 'text/markdown',
          },
        }],
      }))
      .mockResolvedValueOnce(new Response('# Hello'))
    vi.stubGlobal('fetch', fetchMock)

    const store = new PostStore(new Fetcher('https://example.test/data/'))

    const [manifest, meta, content, contentAgain] = await Promise.all([
      store.getManifest(),
      store.getPostMeta('notes/hello'),
      store.getPostContent('notes/hello'),
      store.getPostContent('notes/hello'),
    ])

    expect(manifest).toMatchObject({
      blog: {
        title: 'Versioned blog',
        footer: {
          html: '<p>Legal notice</p>',
        },
      },
    })
    expect(meta).toMatchObject({
      id: 'post-1',
      route: { path: 'notes/hello' },
    })
    expect(content).toEqual({
      text: '# Hello',
      mediaType: 'text/markdown',
      post: meta,
    })
    expect(contentAgain).toBe(content)
    await store.getPostContent('notes/hello')

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://example.test/data/@albaz/index.json',
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://example.test/data/articles/a%20title%201.md',
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects an unversioned manifest instead of adapting it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      posts: [{
        file: 'hello-world.md',
        title: 'Hello',
        summary: 'A legacy post',
        ...postDates,
        tags: ['legacy'],
      }],
    })))

    const store = new PostStore(new Fetcher('/data'))

    await expect(store.getManifest())
      .rejects.toBeInstanceOf(UnsupportedManifestVersionError)
  })
})
