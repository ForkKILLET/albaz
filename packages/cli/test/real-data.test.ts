import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { createCli } from '../src/program'

const configuredDataDir = process.env.ALBAZ_REAL_DATA_DIR
const defaultDataDir = fileURLToPath(
  new URL('../../../.work/real-data/', import.meta.url),
)
const realDataDir = configuredDataDir
  ? path.resolve(configuredDataDir)
  : process.env.npm_lifecycle_event === 'test:real-data'
    ? defaultDataDir
    : null

describe.skipIf(realDataDir === null)('unified CLI with external blog data', () => {
  it('runs flat admin commands without changing admin metadata', async () => {
    if (! realDataDir) throw new Error('real data directory is not configured')

    const manifestFile = path.join(realDataDir, '@albaz/index.json')
    const metadataDir = path.dirname(manifestFile)
    const [manifestBefore, entriesBefore] = await Promise.all([
      fs.readFile(manifestFile),
      fs.readdir(metadataDir),
    ])
    let output = ''
    const run = async (...args: string[]): Promise<Record<string, unknown>> => {
      output = ''
      await createCli({
        admin: {
          io: {
            writeOutput: text => { output += text },
            writeError: () => {},
          },
        },
      }).parseAsync([
        'node',
        'albaz',
        '--data-dir', realDataDir,
        '--json',
        ...args,
      ])
      return JSON.parse(output) as Record<string, unknown>
    }

    const overview = await run('blog')
    const listed = await run('post')
    expect(listed.manifestRevision).toBe(overview.manifestRevision)
    const posts = listed.posts as { id: string }[]
    expect(posts).not.toHaveLength(0)
    for (const post of posts) {
      await expect(run(
        'post', 'get', '--id', post.id,
      )).resolves.toMatchObject({
        post: { id: post.id },
        content: { text: expect.stringMatching(/\S/) },
      })
    }

    const [manifestAfter, entriesAfter] = await Promise.all([
      fs.readFile(manifestFile),
      fs.readdir(metadataDir),
    ])
    expect(manifestAfter).toEqual(manifestBefore)
    expect(entriesAfter.sort()).toEqual(entriesBefore.sort())
  })
})
