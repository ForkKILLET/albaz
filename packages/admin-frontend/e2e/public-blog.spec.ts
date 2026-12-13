import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

test('public blog keeps filters collapsed and combines search with tags within the current folder', async ({ page }) => {
  const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
  const post = (title: string, route: string, summary: string, tags: string[]) => ({
    id: route, title, route: { path: route }, summary, tags,
    createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-23T00:00:00.000Z',
    content: { path: `${route}.md`, mediaType: 'text/markdown' },
  })
  const manifest = { version: 1, blog: { title: 'Example blog', footer: { html: '<p>Site notice</p>' } }, posts: [
    post('Getting started', 'notes/start', 'A short guide', ['vue', 'guide']),
    post('Release notes', 'notes/release', 'Vue release', ['vue']),
    post('Elsewhere', 'news/other', '', ['news']),
  ] }
  const requests: string[] = []
  const server = createServer(async (request, response) => {
    const url = request.url ?? '/'
    requests.push(url)
    if (url === '/@albaz/runtime.json' || url === '/data/@albaz/index.json') {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(url === '/@albaz/runtime.json' ? { version: 1, dataEndpoint: '/data/' } : manifest))
      return
    }
    if (url === '/' || /^\/assets\/[\w.-]+\.(js|css)$/.test(url)) {
      const file = url === '/' ? 'index.html' : url.slice(1)
      response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
      try { response.end(await readFile(path.join(dist, file))); return }
      catch { /* A missing build asset is a normal 404 in this fixture server. */ }
    }
    response.writeHead(404).end()
  }).listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(origin)
    const toggle = page.getByRole('button', { name: /^Filters/ })
    const search = page.getByRole('searchbox', { name: 'Search' })
    const tags = page.getByRole('combobox', { name: 'Tags' })
    const start = page.getByRole('link', { name: 'Getting started' })
    const release = page.getByRole('link', { name: 'Release notes' })
    await expect(search).toBeHidden()
    await expect(start).toBeVisible()
    const count = page.getByText('We have 3 posts.', { exact: true })
    const countBox = (await count.boundingBox())!
    const toggleBox = (await toggle.boundingBox())!
    expect(toggleBox.x).toBeGreaterThan(countBox.x + countBox.width)
    expect(toggleBox.y + toggleBox.height / 2).toBeCloseTo(countBox.y + countBox.height / 2, 0)
    const footer = page.locator('footer')
    await expect(footer.getByText('Site notice')).toBeVisible()
    await expect(footer).toHaveCSS('border-top-width', '0px')
    await toggle.press('Enter')
    await search.fill('short')
    await expect(start).toBeVisible()
    await expect(release).toHaveCount(0)
    await search.clear()
    for (const tag of ['vue', 'guide']) {
      await tags.fill(tag)
      await tags.press('ArrowDown')
      await tags.press('Enter')
    }
    await expect(page.getByText('1 of 3 posts match')).toBeVisible()
    await expect(start).toBeVisible()
    await expect(release).toHaveCount(0)
    await toggle.click()
    await expect(search).toBeHidden()
    await expect(toggle).toHaveText('Filters (2 active)')
    await expect(release).toHaveCount(0)
    await toggle.click()
    await page.getByRole('button', { name: 'Remove tag guide' }).click()
    await expect(release).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(toggle).toBeFocused()
    await expect(page.getByRole('link', { name: 'Elsewhere' })).toBeVisible()
    await page.goto(`${origin}/#/post/notes/`)
    await expect(start).toBeVisible()
    await expect(page.getByRole('link', { name: 'Elsewhere' })).toHaveCount(0)
    await toggle.click()
    await tags.fill('news')
    await expect(page.getByText('No matching tags')).toBeVisible()
    expect(requests.filter(url => url.startsWith('/data/'))).toEqual(['/data/@albaz/index.json'])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
  finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})
