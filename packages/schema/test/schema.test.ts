import fs from 'node:fs/promises'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { Config, PostIndex } from '../src/index'

describe('Config', () => {
  it('applies the current defaults', () => {
    expect(Config.parse({})).toEqual({
      blog: {
        blogTitle: 'My Albaz Blog',
        dataEndpoint: './data',
      },
      dev: {},
    })
  })
})

describe('PostIndex', () => {
  it('parses the scaffolded manifest and coerces its dates', async () => {
    const templatePath = path.resolve(
      import.meta.dirname,
      '../../create-albaz/templates/data/@albaz/index.json',
    )
    const template = await fs.readFile(templatePath, 'utf8')
    const now = '2026-01-02T03:04:05.000Z'
    const index = PostIndex.parse(JSON.parse(template.replaceAll('__NOW__', now)))

    expect(index.posts).toHaveLength(1)
    expect(index.posts[0]?.createdAt).toEqual(new Date(now))
    expect(index.posts[0]?.updatedAt).toEqual(new Date(now))
  })

  it('rejects incomplete post metadata', () => {
    expect(() => PostIndex.parse({ posts: [{ file: 'missing-fields.md' }] })).toThrow()
  })
})
