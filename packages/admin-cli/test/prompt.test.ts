import { describe, expect, it } from 'vitest'

import { formatPrompt, formatPromptIssue } from '../src/prompt'

describe('interactive prompt formatting', () => {
  it('uses the same title and field emphasis as post output', () => {
    expect(formatPrompt({
      message: 'Title',
      color: true,
      style: 'title',
    })).toBe('\u001B[1mTitle: \u001B[22m')
    expect(formatPrompt({
      message: 'Media type',
      defaultValue: 'text/markdown',
      color: true,
    })).toBe('\u001B[2mMedia type [text/markdown]: \u001B[22m')
  })

  it('keeps redirected prompts plain and highlights validation errors', () => {
    expect(formatPrompt({
      message: 'Content path',
      defaultValue: 'post.md',
      color: false,
    })).toBe('Content path [post.md]: ')
    expect(formatPromptIssue('must be relative', true))
      .toBe('\u001B[31m\u001B[1mInvalid value:\u001B[22m\u001B[39m must be relative\n')
  })
})
