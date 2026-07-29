import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'

import { MANIFEST_PATH, parseManifest } from '@albaz/schema'
import { describe, expect, it } from 'vitest'

const fixtureRoot = new URL('../fixtures/blog-data/', import.meta.url)

describe('development blog fixture', () => {
  it('contains a valid manifest v1 and every referenced content file', async () => {
    const raw = JSON.parse(
      await fs.readFile(new URL(MANIFEST_PATH, fixtureRoot), 'utf8'),
    ) as unknown
    const parsed = parseManifest(raw)

    expect(parsed.sourceVersion).toBe(1)
    expect(parsed.manifest.blog.title).toBe('Albaz Frontend Fixture')
    expect(parsed.manifest.posts).not.toHaveLength(0)

    for (const post of parsed.manifest.posts) {
      const content = await fs.readFile(new URL(post.content.path, fixtureRoot))
      expect(content.toString('utf8').trim()).not.toBe('')
      expect(post.content.revision).toBe(
        `sha256:${createHash('sha256').update(content).digest('hex')}`,
      )
    }
  })
})
