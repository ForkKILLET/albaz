import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('#store/config', () => ({
  config: {
    blogTitle: 'Test blog',
    dataEndpoint: 'https://example.test/data/',
  },
}))

import { PostStore } from '../src/stores/blog'
import { Fetcher, joinDataUrl } from '../src/stores/fetcher'
import { HttpError } from '../src/utils/errors'

describe('joinDataUrl', () => {
  it.each([
    ['https://example.test/data', '/post.md', 'https://example.test/data/post.md'],
    ['https://example.test/data/', '/post.md', 'https://example.test/data/post.md'],
    ['./data/', 'nested/post.md', './data/nested/post.md'],
    ['/', '/@albaz/index.json', '/@albaz/index.json'],
  ])('joins %s and %s', (endpoint, path, expected) => {
    expect(joinDataUrl(endpoint, path)).toBe(expected)
  })
})

describe('Fetcher', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns successful responses', async () => {
    const response = new Response('hello')
    const fetchMock = vi.fn().mockResolvedValue(response)
    vi.stubGlobal('fetch', fetchMock)

    await expect(new Fetcher().fetchText('/hello.md')).resolves.toBe('hello')
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/data/hello.md')
  })

  it('throws an HttpError before parsing an unsuccessful response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('missing', { status: 404, statusText: 'Not Found' }),
    ))

    await expect(new Fetcher().fetchText('/missing.md')).rejects.toEqual(
      new HttpError('https://example.test/data/missing.md', 404, 'Not Found'),
    )
  })
})

describe('PostStore', () => {
  it('encodes each content path segment without losing folder separators', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('# Post'))
    vi.stubGlobal('fetch', fetchMock)

    await new PostStore().fetchPostContent('notes/a title #1.md')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.test/data/notes/a%20title%20%231.md',
    )
  })
})
