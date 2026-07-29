import { describe, expect, it } from 'vitest'

import {
  DEFAULT_POST_GET_FIELDS,
  DEFAULT_POST_LIST_FIELDS,
  parsePostFields,
} from '../src/post-fields'

describe('post fields', () => {
  it('leaves an omitted selection distinguishable from the human defaults', () => {
    expect(parsePostFields(undefined)).toBeUndefined()
    expect(DEFAULT_POST_GET_FIELDS).toContain('summary')
    expect(DEFAULT_POST_LIST_FIELDS).toContain('summary')
  })

  it('parses, trims, deduplicates, and preserves field order', () => {
    expect(parsePostFields('summary, title,summary,tags')).toEqual([
      'summary',
      'title',
      'tags',
    ])
  })

  it('rejects empty or unknown fields with available choices', () => {
    expect(() => parsePostFields('title,,author')).toThrowError(
      expect.objectContaining({
        code: 'post_fields_invalid',
        invalidFields: ['', 'author'],
        availableFields: expect.arrayContaining(['title', 'summary']),
      }),
    )
  })
})
