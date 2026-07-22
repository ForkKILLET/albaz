import { describe, expect, it } from 'vitest'

import {
  RUNTIME_CONFIG_PATH,
  RuntimeConfigV1,
} from '../src/index'

describe('RuntimeConfigV1', () => {
  it('parses the public browser configuration', () => {
    expect(RuntimeConfigV1.parse({
      version: 1,
      dataEndpoint: '/data/',
      legacyBlogTitle: 'My Albaz Blog',
    })).toEqual({
      version: 1,
      dataEndpoint: '/data/',
      legacyBlogTitle: 'My Albaz Blog',
    })
    expect(RUNTIME_CONFIG_PATH).toBe('@albaz/runtime.json')
  })

  it('rejects missing and unsupported versions', () => {
    expect(() => RuntimeConfigV1.parse({ dataEndpoint: '/data/' })).toThrow()
    expect(() => RuntimeConfigV1.parse({ version: 2, dataEndpoint: '/data/' })).toThrow()
  })
})
