import { describe, expect, it } from 'vitest'

import { postReferenceFromCli } from '../src/reference'

describe('post CLI references', () => {
  it('uses the positional argument only as a route path', () => {
    expect(postReferenceFromCli('notes/hello.md', undefined)).toEqual({
      kind: 'route',
      value: 'notes/hello.md',
    })
  })

  it('requires --id for a stable id', () => {
    expect(postReferenceFromCli(undefined, 'stable-id')).toEqual({
      kind: 'id',
      value: 'stable-id',
    })
  })

  it('requires one reference', () => {
    expect(() => postReferenceFromCli(undefined, undefined)).toThrowError(
      expect.objectContaining({
        code: 'post_reference_required',
      }),
    )
  })

  it('rejects combining a route path with --id', () => {
    expect(() => postReferenceFromCli(
      'notes/hello.md',
      'stable-id',
    )).toThrowError(expect.objectContaining({
      code: 'post_reference_conflict',
    }))
  })
})
