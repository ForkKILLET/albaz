import { describe, expect, it } from 'vitest'
import { filterPosts, postTagChoices } from '../src/post-filters'

const posts = [
  { title: 'Getting started', summary: 'A short guide', tags: ['vue', 'guide'], route: { path: 'notes/start' }, content: { path: 'markdown/start.md' } },
  { title: 'Release notes', summary: 'Vue release', tags: ['vue'], route: { path: 'news/release' }, content: { path: 'markdown/release.md' } },
]

describe('post filters', () => {
  it('matches any metadata field without case or surrounding whitespace', () => {
    for (const query of [' STARTED ', 'Short', 'notes/start', 'markdown/start.md', 'GUIDE']) {
      expect(filterPosts(posts, query, [])).toEqual([posts[0]])
    }
    expect(filterPosts(posts, '', [])).toEqual(posts)
  })

  it('requires all selected tags and combines them with search', () => {
    expect(postTagChoices(posts, 'en')).toEqual(['guide', 'vue'])
    expect(filterPosts(posts, '', ['vue', 'guide'])).toEqual([posts[0]])
    expect(filterPosts(posts, 'release', ['vue', 'guide'])).toEqual([])
  })
})
