import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import os from 'node:os'
import { expectAlbazFavicon } from './favicon'

test('public blog keeps filters collapsed and combines search with tags within the current folder', async ({ page }) => {
  const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
  const post = (title: string, route: string, summary: string, tags: string[]) => ({
    id: route, title, route: { path: route }, summary, tags,
    createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-23T00:00:00.000Z',
    content: { path: `${route}.md`, mediaType: 'text/markdown' },
  })
  const manifest = { version: 1, blog: { title: 'Example blog', favicon: 'my icon.svg', footer: { html: '<p>Site notice</p>' } }, posts: [
    post('Getting started', 'notes/start', 'A short guide', ['vue', 'guide']),
    post('Release notes', 'notes/release', 'Vue release', ['vue']),
    post('Elsewhere', 'news/other', '', ['news']),
  ] }
  const requests: string[] = []
  const server = createServer(async (request, response) => {
    const url = request.url ?? '/'
    requests.push(url)
    if (url === '/data/my%20icon.svg') {
      response.setHeader('Content-Type', 'image/svg+xml')
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
      return
    }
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
    await expect(page).toHaveTitle('Albaz')
    const count = page.getByText('We have 3 posts.', { exact: true })
    const countBox = (await count.boundingBox())!
    const toggleBox = (await toggle.boundingBox())!
    expect(toggleBox.x).toBeGreaterThan(countBox.x + countBox.width)
    expect(toggleBox.y + toggleBox.height / 2).toBeCloseTo(countBox.y + countBox.height / 2, 0)
    await expect(page.locator('head link[rel="icon"]')).toHaveAttribute('href', '/data/my%20icon.svg')
    const footer = page.locator('footer')
    await expect(footer.getByText('Site notice')).toBeVisible()
    await expect(footer).toHaveCSS('border-top-width', '0px')
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle.locator('svg')).toBeVisible()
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
    await expect(toggle).toHaveAccessibleName('Filters (2 active)')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toHaveText('Filters 2')
    await expect(toggle.locator('.count-badge')).toHaveText('2')
    await expect(release).toHaveCount(0)
    await toggle.click()
    await page.getByRole('button', { name: 'Remove tag guide' }).click()
    await expect(release).toBeVisible()
    const clear = page.getByRole('button', { name: 'Clear filters' })
    await expect(clear).toHaveText('Clear')
    await clear.click()
    await expect(toggle).toBeFocused()
    await expect(page.getByRole('link', { name: 'Elsewhere' })).toBeVisible()
    await page.goto(`${origin}/#/post/notes/`)
    await expect(start).toBeVisible()
    await expect(page.getByRole('link', { name: 'Elsewhere' })).toHaveCount(0)
    await toggle.click()
    await tags.fill('news')
    await expect(page.getByText('No matching tags')).toBeVisible()
    expect(requests.filter(url => url.startsWith('/data/') && url !== '/data/my%20icon.svg')).toEqual(['/data/@albaz/index.json'])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
  finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})

for (const mode of ['build', 'browser'] as const) {
  test(`renders Typst articles in ${mode} mode on a plain static host`, async ({ page }) => {
    test.skip(mode === 'build' && spawnSync('typst', ['compile', '--features', 'html', '--format', 'html', '-', '-'], { input: '= Test' }).status !== 0, 'Typst CLI with HTML support not installed')
    const root = await mkdtemp(path.join(os.tmpdir(), 'albaz-typst-public-'))
    const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
    const pathname = 'notes/示例.typ'
    const fontPath = 'fonts/自定义.ttf'
    const bundledFont = (await readdir(path.join(dist, 'assets'))).find(file => /^DejaVuSansMono-.*\.ttf$/.test(file))
    const article = '#import "../fmt.typ": greeting\n= Sample\n#greeting\n\n$x^2$'
    const files = new Map([
      [pathname, article],
      ['fmt.typ', '#include "retry.typ"\n#include "nested.typ"\n#let greeting = [Rendered by Typst]'],
      ['retry.typ', 'Retry'], ['nested.typ', 'Nested'],
    ])
    await mkdir(path.join(root, 'notes'))
    const archives = new Map<string, Buffer>()
    if (mode === 'browser') {
      files.set(pathname, '#import "@preview/parent:1.0.0": note\n#note\n' + article)
      for (const name of ['parent', 'child', 'ondemand']) {
        await writeFile(path.join(root, 'typst.toml'), `[package]\nname = "${name}"\nversion = "1.0.0"\nentrypoint = "lib.typ"`)
        await writeFile(path.join(root, 'lib.typ'), name === 'parent'
          ? '#import "@preview/child:1.0.0": note\n#import "@preview/ondemand:1.0.0"'
          : '#let note = [From mirror]')
        archives.set(`/site/packages/preview/${name}-1.0.0.tar.gz`, execFileSync('tar', ['-czf', '-', 'typst.toml', 'lib.typ'], { cwd: root }))
      }
    }
    await Promise.all([...files].map(([file, body]) => writeFile(path.join(root, file), body)))
    const html = mode === 'build' ? execFileSync('typst', ['compile', '--features', 'html', '--format', 'html', '--root', root, path.join(root, pathname), '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) : ''
    const post = { id: 'typst', title: 'Typst article', summary: '', tags: [], route: { path: 'typst' },
      createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-23T00:00:00.000Z',
      content: { mediaType: 'text/typst', path: pathname, dependencies: [
        { path: 'fmt.typ', source: 'auto' }, { path: 'retry.typ', source: 'manual' },
      ], typst: { packages: ['@preview/parent:1.0.0', '@preview/child:1.0.0'] } } }
    const requests: string[] = []
    let releaseCompiler!: () => void
    const compilerGate = new Promise<void>(resolve => { releaseCompiler = resolve })
    const server = createServer(async (request, response) => {
      const url = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      requests.push(url)
      if (url.includes('web_compiler') && url.endsWith('.wasm')) await compilerGate
      if (url === '/site/data/retry.typ' && requests.filter(item => item === url).length === 1) return response.writeHead(503).end()
      const json = (value: unknown) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
      if (archives.has(url)) return response.end(archives.get(url))
      if (url === '/site/@albaz/runtime.json') return json({ version: 1, dataEndpoint: './data/', typst: {
        render: mode, fonts: [fontPath], packages: { endpoint: './packages' },
      } })
      if (url === '/site/data/@albaz/index.json') return json({ version: 1, blog: { title: 'Typst blog' }, posts: [post] })
      if (mode === 'build' && url === `/site/@albaz/typst/${pathname}.json`) return json({ html, revision: `sha256:${'0'.repeat(64)}` })
      if (mode === 'browser' && url.startsWith('/site/data/') && files.has(url.slice('/site/data/'.length))) return response.end(files.get(url.slice('/site/data/'.length)))
      if (url === `/site/data/${fontPath}` && bundledFont) return response.end(await readFile(path.join(dist, 'assets', bundledFont)))
      if (url === '/site/' || /^\/site\/assets\/[\w.-]+\.(?:js|css|wasm|otf|ttf)$/.test(url)) {
        const file = url === '/site/' ? 'index.html' : url.slice('/site/'.length)
        const mime = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream'
        try {
          const body = await readFile(path.join(dist, file))
          return response.writeHead(200, { 'Content-Type': mime, 'Content-Length': body.length }).end(body)
        }
        catch { /* Not a built asset. */ }
      }
      response.writeHead(404).end()
    }).listen(0, '127.0.0.1')
    try {
      await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
      await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/site/`)
      const link = page.getByRole('link', { name: 'Typst article' })
      await expect(link).toBeVisible()
      await expectAlbazFavicon(page)
      expect(requests.some(url => /typst.*\.(?:wasm|js)$/.test(url))).toBe(false)
      expect(requests).not.toContain(`/site/data/${fontPath}`)
      expect(requests.some(url => url.includes('/packages/'))).toBe(false)
      // Capture short-lived stages even on a fast localhost connection.
      await page.evaluate(() => {
        const stages = new Set<string>()
        new MutationObserver(() => {
          document.querySelectorAll('[role=progressbar]').forEach(bar => {
            stages.add([bar.getAttribute('aria-label'), bar.getAttribute('aria-valuenow'), document.querySelector('.loading code')?.textContent].join(' '))
          })
          document.body.dataset.stages = [...stages].join('\n')
        }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow', 'aria-label'] })
      })
      await link.click()
      if (mode === 'build') {
        await expect(page.getByText('Rendered by Typst')).toBeVisible()
        await expect(page.locator('.typst math')).toHaveCount(1)
        expect(requests).not.toContain(`/site/data/${pathname}`)
      }
      else {
        // Hold the compiler response to prove that the other resources load independently.
        for (const name of ['Renderer', 'Fonts', 'Post', 'External packages']) {
          await expect(page.getByRole('progressbar', { name, exact: true })).toHaveAttribute('aria-valuenow', '100')
        }
        await expect(page.getByText('On demand')).toBeVisible()
        expect(requests).not.toContain('/site/data/nested.typ')
        expect(requests).not.toContain('/site/packages/preview/ondemand-1.0.0.tar.gz')
        expect(requests).toContain(`/site/data/${fontPath}`)
        releaseCompiler()
        await expect(page.locator('.typst svg.typst-doc')).toBeVisible({ timeout: 20_000 })
        for (const file of [pathname, 'fmt.typ', 'nested.typ', fontPath]) {
          expect(requests.filter(url => url === '/site/data/' + file)).toHaveLength(1)
        }
        expect(requests.filter(url => url === '/site/data/retry.typ')).toHaveLength(2)
        for (const url of archives.keys()) expect(requests.filter(item => item === url)).toHaveLength(1)
        expect(await page.evaluate(() => crossOriginIsolated)).toBe(false)
      }
      const stages = await page.locator('body').getAttribute('data-stages')
      if (mode === 'browser') {
        expect(stages).toContain('Compiler 100')
        expect(stages).toContain('Loading Typst dependency…  @preview/ondemand:1.0.0')
        expect(stages).not.toContain('Loading Typst dependency…  @preview/parent:1.0.0')
        expect(stages).toContain('Loading Typst dependency…  retry.typ')
        expect(stages).toContain('Loading Typst dependency…  nested.typ')
        expect(stages).toContain('Compiling Typst post…')
        expect(stages).toContain('Rendering post…')
      }
      else expect(stages).toContain('Loading precompiled Typst post…')
      await expect(page.getByRole('progressbar')).toHaveCount(0)
      const bodySize = () => page.locator('.typst').evaluate(el => {
        const svg = el.querySelector('svg.typst-doc')
        return svg instanceof SVGSVGElement ? svg.getScreenCTM()!.a * 11 : parseFloat(getComputedStyle(el).fontSize)
      })
      expect(await bodySize()).toBeCloseTo(16, 1)
      await page.getByRole('button', { name: 'Increase text size' }).click()
      expect(await bodySize()).toBeCloseTo(17.6, 1)
      expect(await page.evaluate(() => localStorage.getItem('albaz:reading-size'))).toBe('110')
      if (mode === 'browser') {
        await page.setViewportSize({ width: 375, height: 812 })
        expect(await bodySize()).toBeCloseTo(17.6, 1)
        await page.getByRole('button', { name: 'Fit width' }).click()
        await expect.poll(() => page.locator('.typst').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
        expect(await bodySize()).toBeLessThan(16)
      }
      await page.getByRole('button', { name: 'Reset text size' }).click()
      expect(await bodySize()).toBeCloseTo(16, 1)
      await page.getByRole('button', { name: 'Decrease text size' }).click()
      expect(await bodySize()).toBeCloseTo(14.4, 1)
    }
    finally {
      releaseCompiler()
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
}
