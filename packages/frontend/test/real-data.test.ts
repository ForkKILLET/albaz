import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { MANIFEST_PATH, parseManifest } from '@albaz/schema'
import { describe, expect, it } from 'vitest'

const configuredDataDir = process.env.ALBAZ_REAL_DATA_DIR
const defaultDataDir = fileURLToPath(
  new URL('../../../.work/real-data/', import.meta.url),
)
const realDataDir = configuredDataDir
  ? path.resolve(configuredDataDir)
  : process.env.npm_lifecycle_event === 'test:real-data'
    ? defaultDataDir
    : null

describe.skipIf(realDataDir === null)('external blog data', () => {
  it('is manifest v1 with every referenced content file available', async () => {
    if (! realDataDir) throw new Error('real data directory is not configured')

    const manifestFile = path.join(realDataDir, MANIFEST_PATH)
    let manifestText: string
    try {
      manifestText = await fs.readFile(manifestFile, 'utf8')
    }
    catch (cause) {
      throw new Error(
        `Cannot read ${manifestFile}; set ALBAZ_REAL_DATA_DIR or create .work/real-data`,
        { cause },
      )
    }

    const parsed = parseManifest(JSON.parse(manifestText) as unknown)

    expect(parsed.sourceVersion).toBe(1)
    expect(parsed.manifest.posts).not.toHaveLength(0)

    for (const post of parsed.manifest.posts) {
      const contentFile = path.join(realDataDir, post.content.path)
      const content = await fs.readFile(contentFile)
      expect(
        content.toString('utf8').trim(),
        `empty content for post ${post.id}`,
      ).not.toBe('')
      expect(post.content.revision).toBe(
        `sha256:${createHash('sha256').update(content).digest('hex')}`,
      )
    }
  })
})
