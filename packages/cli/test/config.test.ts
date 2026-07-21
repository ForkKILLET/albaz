import { describe, expect, it } from 'vitest'

import type { BlogConfig } from '@albaz/schema'

import { generateConfigScript, patchConfigHtml } from '../src/utils/config'

const config: BlogConfig = {
  blogTitle: 'A test blog',
  dataEndpoint: 'https://example.test/data',
}

describe('HTML config injection', () => {
  it('generates the frontend bootstrap assignment', () => {
    expect(generateConfigScript(config)).toBe(
      '<script>window.__ALBAZ_BLOG_CONFIG__ = ' + JSON.stringify(config) + ';</script>',
    )
  })

  it('does not allow config text to close the bootstrap script', () => {
    const script = generateConfigScript({
      ...config,
      blogTitle: '</script><script>globalThis.compromised = true</script>',
    })

    expect(script.match(/<\/script>/g)).toHaveLength(1)
    expect(script).toContain('\\u003c/script>')
  })

  it('replaces an existing bootstrap assignment', () => {
    const original = '<html><head><script>window.__ALBAZ_BLOG_CONFIG__ = {};</script></head></html>'
    expect(patchConfigHtml(original, config)).toBe(
      `<html><head>${generateConfigScript(config)}</head></html>`,
    )
  })
})
