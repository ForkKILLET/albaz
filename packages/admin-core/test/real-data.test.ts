import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { MANIFEST_PATH } from '@albaz/schema'
import { describe, expect, it } from 'vitest'

import { openFileSystemAdmin } from '../src/index'

const configuredDataDir = process.env.ALBAZ_REAL_DATA_DIR
const defaultDataDir = fileURLToPath(
  new URL('../../../.work/real-data/', import.meta.url),
)
const realDataDir = configuredDataDir
  ? path.resolve(configuredDataDir)
  : process.env.npm_lifecycle_event === 'test:real-data'
    ? defaultDataDir
    : null

describe.skipIf(realDataDir === null)('admin with external blog data', () => {
  it('reads every post without changing the data directory', async () => {
    if (! realDataDir) throw new Error('real data directory is not configured')

    const manifestFile = path.join(realDataDir, MANIFEST_PATH)
    const metadataDir = path.dirname(manifestFile)
    let manifestBefore: Uint8Array
    let metadataEntriesBefore: string[]
    try {
      [manifestBefore, metadataEntriesBefore] = await Promise.all([
        fs.readFile(manifestFile),
        fs.readdir(metadataDir),
      ])
    }
    catch (cause) {
      throw new Error(
        `Cannot read ${manifestFile}; set ALBAZ_REAL_DATA_DIR or create .work/real-data`,
        { cause },
      )
    }

    const admin = await openFileSystemAdmin({ dataDir: realDataDir })
    const snapshot = await admin.getSnapshot()
    const report = await admin.validate()

    expect(snapshot.manifest.version).toBe(1)
    expect(snapshot.manifest.posts).not.toHaveLength(0)
    expect(report).toEqual({ valid: true, issues: [] })
    for (const metadata of snapshot.manifest.posts) {
      const post = await admin.getPost(metadata.id)
      expect(post.post.id).toBe(metadata.id)
      expect(post.content.text.trim(), `empty content for post ${metadata.id}`).not.toBe('')
    }

    const [manifestAfter, metadataEntriesAfter] = await Promise.all([
      fs.readFile(manifestFile),
      fs.readdir(metadataDir),
    ])
    expect(manifestAfter).toEqual(manifestBefore)
    expect(metadataEntriesAfter.sort()).toEqual(metadataEntriesBefore.sort())
  })
})
