import { describe, expect, it } from 'vitest'

import {
  DEFAULT_POST_LIST_FIELDS,
  parsePostListFields,
} from '../src/post-fields'

describe('post list fields', () => {
  it('leaves an omitted selection distinguishable from the human defaults', () => {
    expect(parsePostListFields(undefined)).toBeUndefined()
    expect(DEFAULT_POST_LIST_FIELDS).toContain('summary')
  })

  it('parses, trims, deduplicates, and preserves field order', () => {
    expect(parsePostListFields('summary, title,summary,tags')).toEqual([
      'summary',
      'title',
      'tags',
    ])
  })

  it('rejects empty or unknown fields with available choices', () => {
    expect(() => parsePostListFields('title,,author')).toThrowError(
      expect.objectContaining({
        code: 'post_fields_invalid',
        invalidFields: ['', 'author'],
        availableFields: expect.arrayContaining(['title', 'summary']),
      }),
    )
  })
})
