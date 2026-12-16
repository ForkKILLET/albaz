import { describe, expect, it } from 'vitest'

import {
  RUNTIME_CONFIG_PATH,
  RuntimeConfigV1,
  TypstPackageEndpoint,
} from '../src/index'

describe('RuntimeConfigV1', () => {
  it('allows site paths and HTTP package sources only', () => {
    for (const endpoint of ['./@albaz/typst/packages/', '/packages', 'https://cdn.example.org/typst']) {
      expect(TypstPackageEndpoint.parse(endpoint)).toBe(endpoint)
    }
    for (const endpoint of ['', 'file:///tmp', '//example.org', 'https://user@example.org/', './a?key=1', '#hash']) {
      expect(TypstPackageEndpoint.safeParse(endpoint).success).toBe(false)
    }
  })

  it('parses the public browser configuration', () => {
    expect(RuntimeConfigV1.parse({
      version: 1,
      dataEndpoint: '/data/',
    })).toEqual({
      version: 1,
      dataEndpoint: '/data/',
    })
    expect(RUNTIME_CONFIG_PATH).toBe('@albaz/runtime.json')
  })

  it('rejects missing and unsupported versions', () => {
    expect(() => RuntimeConfigV1.parse({ dataEndpoint: '/data/' })).toThrow()
    expect(() => RuntimeConfigV1.parse({ version: 2, dataEndpoint: '/data/' })).toThrow()
  })
})
