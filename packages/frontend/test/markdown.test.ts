import { describe, expect, it } from 'vitest'

import { PostMeta } from '@albaz/schema'
import { PostStore } from '../src/stores/blog'
import { Fetcher } from '../src/stores/fetcher'
import { renderMarkdown } from '@albaz/frontend-shared'

const makePost = (
  id: string,
  routePath: string,
  contentPath: string,
) => PostMeta.parse({
  id,
  route: { path: routePath },
  title: id,
  summary: '',
  createdAt: new Date('2026-07-01T00:00:00Z'),
  updatedAt: new Date('2026-07-01T00:00:00Z'),
  tags: [],
  content: {
    path: contentPath,
    mediaType: 'text/markdown',
  },
})

describe('Markdown content links', () => {
  it('rewrites posts, fragments, and assets using content.path', async () => {
    const current = makePost('current', 'notes/current', 'posts/2026/current.md')
    const target = makePost('target', 'projects/albaz', 'posts/guides/albaz.md')
    const store = new PostStore(new Fetcher('./data'))
    store.postMetasByContentPath.set(current.content.path, current)
    store.postMetasByContentPath.set(target.content.path, target)

    const html = await renderMarkdown(
      [
        '# Overview',
        '[Albaz](../guides/albaz.md#install)',
        '[Albaz reference][albaz]',
        '[Section](#overview)',
        '[Document](./manual.pdf)',
        '![Cover](./images/cover%20image.png)',
        '![Reference image][cover]',
        '[External](https://example.com/)',
        '[albaz]: ../guides/albaz.md#reference',
        '[cover]: ./images/reference.png',
      ].join('\n\n'),
      (href, kind) => store.resolveContentHref(
        current,
        href,
        kind,
        (routePath, suffix) => `#/post/${routePath}${suffix}`,
      ),
    )

    expect(html).toContain('<h1 id="overview">Overview</h1>')
    expect(html).toContain('href="#/post/projects/albaz#install"')
    expect(html).toContain('href="#/post/projects/albaz#reference"')
    expect(html).toContain('href="#/post/notes/current#overview"')
    expect(html).toContain('href="./data/posts/2026/manual.pdf"')
    expect(html).toContain('src="./data/posts/2026/images/cover%20image.png"')
    expect(html).toContain('src="./data/posts/2026/images/reference.png"')
    expect(html).toContain('href="https://example.com/"')
  })

  it('treats an image as an asset even when its path belongs to a post', async () => {
    const current = makePost('current', 'notes/current', 'posts/current.md')
    const target = makePost('target', 'image-route', 'posts/image.md')
    const store = new PostStore(new Fetcher('/data'))
    store.postMetasByContentPath.set(target.content.path, target)

    const html = await renderMarkdown(
      '![Image](./image.md)',
      (href, kind) => store.resolveContentHref(
        current,
        href,
        kind,
        (routePath, suffix) => `#/post/${routePath}${suffix}`,
      ),
    )

    expect(html).toContain('src="/data/posts/image.md"')
  })
})
