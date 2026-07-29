import { describe, expect, it } from 'vitest'

import {
  resolveContentLink,
  type ContentLinkPost,
} from '../src/index'

const post = (
  routePath: string,
  contentPath: string,
): ContentLinkPost => ({
  route: { path: routePath },
  content: { path: contentPath },
})

const currentPost = post('notes/current', 'posts/2026/current.md')
const targetPost = post('projects/albaz', 'posts/guides/Albaz 入门.md')
const posts = new Map([
  [currentPost.content.path, currentPost],
  [targetPost.content.path, targetPost],
])

describe('resolveContentLink', () => {
  it('resolves relative links against content.path and finds their post', () => {
    expect(resolveContentLink(
      '../guides/Albaz%20%E5%85%A5%E9%97%A8.md#install',
      currentPost.content.path,
      posts,
    )).toEqual({
      kind: 'relative',
      href: '../guides/Albaz%20%E5%85%A5%E9%97%A8.md#install',
      contentPath: 'posts/guides/Albaz 入门.md',
      suffix: '#install',
      post: targetPost,
    })
  })

  it('returns a normalized asset path when no post matches', () => {
    expect(resolveContentLink(
      './images/../cover.png?size=large',
      currentPost.content.path,
      posts,
    )).toEqual({
      kind: 'relative',
      href: './images/../cover.png?size=large',
      contentPath: 'posts/2026/cover.png',
      suffix: '?size=large',
      post: undefined,
    })
  })

  it('classifies links that should not resolve against content.path', () => {
    expect(resolveContentLink('#overview', currentPost.content.path, posts))
      .toEqual({ kind: 'same-document', href: '#overview', suffix: '#overview' })
    expect(resolveContentLink('https://example.com/a', currentPost.content.path, posts))
      .toEqual({ kind: 'unchanged', href: 'https://example.com/a', reason: 'external' })
    expect(resolveContentLink('//example.com/a', currentPost.content.path, posts))
      .toEqual({ kind: 'unchanged', href: '//example.com/a', reason: 'external' })
    expect(resolveContentLink('/about', currentPost.content.path, posts))
      .toEqual({ kind: 'unchanged', href: '/about', reason: 'root-relative' })
  })

  it('rejects links that escape the data root or encode path separators', () => {
    expect(resolveContentLink('../../../outside.md', currentPost.content.path, posts))
      .toEqual({
        kind: 'invalid',
        href: '../../../outside.md',
        reason: 'outside-data-root',
      })
    expect(resolveContentLink('../bad%2Fpath.md', currentPost.content.path, posts))
      .toEqual({
        kind: 'invalid',
        href: '../bad%2Fpath.md',
        reason: 'unsafe-path',
      })
    expect(resolveContentLink('../bad%ZZ.md', currentPost.content.path, posts))
      .toEqual({
        kind: 'invalid',
        href: '../bad%ZZ.md',
        reason: 'invalid-encoding',
      })
  })
})
