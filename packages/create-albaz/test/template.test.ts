import fs from 'node:fs/promises'

import { describe, expect, it } from 'vitest'

import { renderDataManifestTemplate } from '../src/template'

const manifestTemplateUrl = new URL('../templates/data/@albaz/index.json', import.meta.url)
const configTemplateUrl = new URL('../templates/prebuilt/albaz.config.yaml', import.meta.url)

describe('create-albaz templates', () => {
  it('renders a manifest v1 with the selected blog name and one Markdown post', async () => {
    const template = await fs.readFile(manifestTemplateUrl, 'utf8')
    const now = '2026-07-22T01:02:03.456Z'

    const rendered = renderDataManifestTemplate(template, {
      blogName: 'My "quoted" blog',
      now,
    })
    const manifest = JSON.parse(rendered)

    expect(rendered).not.toContain('__BLOG_NAME__')
    expect(rendered).not.toContain('__NOW__')
    expect(manifest).toEqual({
      version: 1,
      blog: {
        title: 'My "quoted" blog',
      },
      posts: [
        {
          id: 'hello-world',
          route: {
            path: 'hello-world',
          },
          title: 'Hello World',
          summary: 'My first post in Albaz',
          content: {
            path: 'hello-world.md',
            mediaType: 'text/markdown',
          },
          createdAt: now,
          updatedAt: now,
          tags: ['albaz', 'test'],
        },
      ],
    })
  })

  it('uses the canonical data configuration shape', async () => {
    const config = await fs.readFile(configTemplateUrl, 'utf8')

    expect(config).toBe([
      'data:',
      '  endpoint: /data',
      '  localDir: ./data',
      '',
    ].join('\n'))
    expect(config).not.toContain('__BLOG_NAME__')
    expect(config).not.toContain('blogTitle')
    expect(config).not.toContain('dataDir')
  })
})
