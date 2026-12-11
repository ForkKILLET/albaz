import { test, expect } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

let root: string
let server: ChildProcess
let launchUrl: string

test.beforeEach(async ({}, testInfo) => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-ui-'))
  await fs.cp(new URL('../../frontend/fixtures/blog-data/', import.meta.url), root, { recursive: true })
  const bin = new URL('../../cli/dist/index.js', import.meta.url)
  const dev = testInfo.title.includes('development middleware')
  server = spawn(process.execPath, [bin.pathname, 'admin', '--port', '0', '--data-dir', root, '--json', ...(dev ? ['--dev'] : [])], { stdio: ['ignore', 'pipe', 'pipe'] })
  launchUrl = await new Promise<string>((resolve, reject) => {
    let output = ''
    let errorOutput = ''
    server.stderr!.on('data', chunk => { errorOutput += chunk })
    server.stdout!.on('data', chunk => {
      output += chunk
      const lines = output.split('\n')
      output = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('{')) {
          try { resolve(JSON.parse(line).launchUrl) }
          catch (cause) { reject(cause) }
        }
      }
    })
    server.once('error', reject)
    server.once('exit', code => reject(new Error(`Albaz exited (${code}): ${errorOutput}`)))
  })
})

test.afterEach(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise<void>(resolve => {
      server.once('exit', () => resolve())
      server.kill('SIGTERM')
    })
  }
  await fs.rm(root, { recursive: true, force: true })
})

test('browse, create, edit, preview, reload, and remove a post', async ({ page }) => {
  await page.goto(launchUrl)
  await expect(page.getByRole('heading', { name: 'Posts', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(page.url()).not.toContain('token=')
  await page.getByRole('searchbox').fill('absent')
  await expect(page.getByText('No posts match these filters.')).toBeVisible()
  await page.getByRole('link', { name: '+ New post', exact: true }).click()
  await page.getByLabel('Title', { exact: true }).fill('New article')
  await page.getByLabel('Summary', { exact: true }).fill('A summary')
  await page.getByLabel('Route path').fill('notes/new')
  await expect(page.getByLabel('Content path')).toHaveValue('notes/new.md')
  await page.getByLabel('Tags', { exact: true }).fill('test')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Article content').fill('# New article\n\nHello')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'New article' })).toBeVisible()
  await page.getByRole('button', { name: 'Create post' }).click()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
  expect(await fs.readFile(path.join(root, 'notes/new.md'), 'utf8')).toBe('# New article\n\nHello')
  await page.getByLabel('Article content').fill('# Edited')
  await page.getByLabel('Article content').press('Control+s')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.reload()
  await expect(page.getByLabel('Article content')).toHaveValue('# Edited')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Remove post' }).click()
  await expect(page.getByText('Removed article reference.', { exact: false })).toBeVisible()
  expect(await fs.readFile(path.join(root, 'notes/new.md'), 'utf8')).toBe('# Edited')
})

test('preserves a draft on an outside edit and prevents accidental navigation', async ({ page }) => {
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  const editor = page.getByLabel('Article content')
  await editor.fill('# My draft')
  await fs.writeFile(path.join(root, 'posts/welcome.md'), '# Outside change')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('changed outside this editor')
  await expect(editor).toHaveValue('# My draft')
  await page.getByRole('button', { name: 'Compare latest' }).click()
  await expect(page.getByText('# Outside change', { exact: true })).toBeVisible()
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('link', { name: '← Posts' }).click()
  await expect(editor).toHaveValue('# My draft')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Discard draft and reload' }).click()
  await expect(editor).toHaveValue('# Outside change')
})

test('keeps raw HTML preview isolated and supports a narrow light-mode layout', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto(launchUrl)
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByRole('link', { name: '+ New post', exact: true }).click()
  await page.getByLabel('Media type').selectOption('text/html')
  await page.getByLabel('Article content').fill('<h1>HTML preview</h1>')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'HTML preview' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', '')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

test('keeps the dark theme and supports the desktop editor layout', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  await expect(page.getByLabel('Article content')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim())).toBe('#242424')
})

test('serves the same app and API through development middleware', async ({ page }) => {
  await page.goto(launchUrl)
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => [...document.scripts].some(script => script.src.includes('/@vite/client')))).toBe(true)
})
