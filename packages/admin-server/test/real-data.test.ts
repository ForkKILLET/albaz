import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import type { BlogSnapshot, PostSnapshot } from '@albaz/admin-core'
import { MANIFEST_PATH } from '@albaz/schema'
import { startAdminServer } from '../src'

const realDataDir = process.env.ALBAZ_REAL_DATA_DIR
  ?? (process.env.npm_lifecycle_event === 'test:real-data'
    ? fileURLToPath(new URL('../../../.work/real-data/', import.meta.url))
    : null)

describe.skipIf(realDataDir === null)('admin HTTP with external blog data', () => {
  it('reads the actual manifest and all posts without modifying admin metadata', async () => {
    if (! realDataDir) throw new Error('real data directory is not configured')
    const manifestFile = path.join(realDataDir, MANIFEST_PATH)
    const entriesBefore = await fs.readdir(path.dirname(manifestFile))
    const manifestBefore = await fs.readFile(manifestFile)
    const service = await startAdminServer({ dataDir: realDataDir, port: 0 })
    const read = async <T>(route: string): Promise<T> => {
      const response = await fetch(service.url + '/api/v1' + route, {
        headers: { Authorization: `Bearer ${service.token}` },
      })
      expect(response.status).toBe(200)
      return response.json() as Promise<T>
    }
    try {
      const snapshot = await read<BlogSnapshot>('/snapshot')
      expect(snapshot.manifest.posts.length).toBeGreaterThan(0)
      for (const post of snapshot.manifest.posts) {
        const result = await read<PostSnapshot>(`/posts/${encodeURIComponent(post.id)}`)
        expect(result.post.id).toBe(post.id)
        expect(result.content.text).toMatch(/\S/)
      }
      expect(await fs.readFile(manifestFile)).toEqual(manifestBefore)
      expect((await fs.readdir(path.dirname(manifestFile))).sort()).toEqual(entriesBefore.sort())
    }
    finally {
      await service.close()
    }
  })
})
