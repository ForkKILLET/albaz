import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../src'

describe('shared Markdown renderer', () => {
  it('generates headings and allows the host to resolve relative links', async () => {
    const html = await renderMarkdown('# Hello\n\n[Article](notes.md)', href => '/data/' + href)
    expect(html).toContain('<h1 id="hello">Hello</h1>')
    expect(html).toContain('href="/data/notes.md"')
  })
})
