import { beforeEach, describe, expect, it, vi } from 'vitest'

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

    await expect(new Fetcher('https://example.test/data/').fetchText('/hello.md')).resolves.toBe('hello')
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/data/hello.md')
  })

  it('throws an HttpError before parsing an unsuccessful response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('missing', { status: 404, statusText: 'Not Found' }),
    ))

    await expect(new Fetcher('https://example.test/data/').fetchText('/missing.md')).rejects.toEqual(
      new HttpError('https://example.test/data/missing.md', 404, 'Not Found'),
    )
  })
})
