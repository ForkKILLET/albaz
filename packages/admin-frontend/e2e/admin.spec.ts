import { test, expect } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

let root: string
let server: ChildProcess
let launchUrl: string
let liveSite: http.Server | undefined
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trimEnd()
const seedGit = () => {
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Albaz Test')
  git('config', 'user.email', 'test@example.test')
  git('config', 'commit.gpgsign', 'false')
  git('add', '.')
  git('commit', '-qm', 'Initial')
}

test.beforeEach(async ({}, testInfo) => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-ui-'))
  await fs.cp(new URL('../../frontend/fixtures/blog-data/', import.meta.url), root, { recursive: true })
  const bin = new URL('../../cli/dist/index.js', import.meta.url)
  const dev = testInfo.title.includes('development middleware')
  const args = [bin.pathname, 'admin', '--port', '0', '--data-dir', root, '--json', ...(dev ? ['--dev'] : [])]
  if (testInfo.title.includes('live deployment')) {
    const manifest = await fs.readFile(path.join(root, '@albaz/index.json'))
    const body = await fs.readFile(path.join(root, 'posts/welcome.md'))
    liveSite = http.createServer((request, response) => response.end(request.url === '/@albaz/index.json' ? manifest : body))
    await new Promise<void>(resolve => { liveSite!.listen(0, '127.0.0.1', resolve) })
    const address = liveSite.address()
    if (! address || typeof address === 'string') throw new Error('Expected an HTTP address')
    const config = path.join(root, 'deployment.yaml')
    await fs.writeFile(config, `data:\n  endpoint: http://127.0.0.1:${address.port}/\n`)
    args.push('--config', config)
  }
  server = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] })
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
  if (liveSite) {
    if (liveSite.listening) await new Promise<void>(resolve => { liveSite!.close(() => resolve()) })
    liveSite = undefined
  }
  await fs.rm(root, { recursive: true, force: true })
})

test('shows live deployment separately from local synchronization', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  let checks = 0
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/deployment') checks++ })
  await page.goto(launchUrl)
  const row = page.getByRole('row').filter({ hasText: 'Welcome to Albaz' })
  await expect(row.getByText('Synchronized', { exact: true })).toBeVisible()
  await expect(row.getByText('Matches live site')).toBeVisible()
  await row.getByRole('link').click()
  await page.getByLabel('Article content').fill('# Local edit')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.getByRole('link', { name: '← Posts' }).click()
  await expect(row.getByText('Synchronized', { exact: true })).toBeVisible()
  await expect(row.getByText('Matches live site')).toBeVisible()
  expect(checks).toBe(1)
  await page.setViewportSize({ width: 1060, height: 812 })
  const deploymentColumn = page.getByRole('columnheader', { name: 'Deployment', exact: true })
  const before = (await deploymentColumn.boundingBox())!
  let finishDeployment!: () => void
  const pauseDeployment = new Promise<void>(resolve => { finishDeployment = resolve })
  await page.route('**/api/v1/deployment', async route => {
    await pauseDeployment
    await route.continue()
  }, { times: 1 })
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  try {
    await expect(row.getByText('Checking…')).toBeVisible()
    const checking = (await deploymentColumn.boundingBox())!
    expect(checking.x).toBeCloseTo(before.x)
    expect(checking.width).toBeCloseTo(before.width)
  }
  finally { finishDeployment() }
  await expect(row.getByText('Local version differs')).toBeVisible()
  expect(checks).toBe(2)
  const after = (await deploymentColumn.boundingBox())!
  expect(after.x).toBeCloseTo(before.x)
  expect(after.width).toBeCloseTo(before.width)
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await new Promise<void>(resolve => { liveSite!.close(() => resolve()) })
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(row.getByText('Unknown', { exact: true })).toBeVisible()
  await expect(row.getByText('Synchronized', { exact: true })).toBeVisible()
  expect(checks).toBe(3)
})

for (const width of [1360, 375]) {
  test(`only scrolls overflowing pages and pins navigation at ${width}px`, async ({ page }) => {
    seedGit()
    await page.setViewportSize({ width, height: 900 })
    await page.goto(launchUrl)
    const nav = page.getByRole('navigation', { name: 'Admin navigation' })
    const header = page.getByRole('banner')
    const scrollRange = () => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    await expect(page.getByText('All content matches the local manifest', { exact: false })).toBeVisible()
    expect(await scrollRange()).toBe(0)
    await nav.getByRole('link', { name: 'Versions' }).click()
    await expect(page.getByText('No pending blog changes.')).toBeVisible()
    expect(await scrollRange()).toBe(0)

    const manifestPath = path.join(root, '@albaz/index.json')
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    const [original] = manifest.posts
    for (let i = 1; i <= 16; i++) {
      const file = `posts/extra-${i}.md`
      await fs.copyFile(path.join(root, original.content.path), path.join(root, file))
      manifest.posts.push({ ...original, id: `extra-${i}`, title: `Extra post ${i}`, route: { path: `extra-${i}` }, content: { ...original.content, path: file } })
    }
    await fs.writeFile(manifestPath, JSON.stringify(manifest))
    await nav.getByRole('link', { name: 'Posts' }).click()
    await expect(page.getByRole('link', { name: 'Extra post 16' })).toBeAttached()
    const headerHeight = (await header.boundingBox())!.height
    const sidebar = page.getByRole('complementary')
    expect((await sidebar.boundingBox())!.y).toBeCloseTo(headerHeight, 0)
    const navTop = (await nav.boundingBox())!.y
    expect(await scrollRange()).toBeGreaterThan(headerHeight + 100)

    await page.evaluate(() => window.scrollTo(0, 24))
    expect((await nav.boundingBox())!.y).toBeCloseTo(navTop - 24, 0)
    await page.evaluate(y => window.scrollTo(0, y), headerHeight + 100)
    expect((await header.boundingBox())!.y).toBeLessThanOrEqual(-headerHeight)
    const sticky = width === 375 ? sidebar : nav
    const stickyBox = (await sticky.boundingBox())!
    expect(stickyBox.y).toBeCloseTo(0, 0)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    expect((await sticky.boundingBox())!.y).toBeCloseTo(stickyBox.y, 0)
    await nav.getByRole('link', { name: 'Versions' }).click()
    await expect(page.getByRole('heading', { name: 'Versions' })).toBeVisible()
  })
}

test('browse, create, edit, preview, reload, and remove a post', async ({ page }) => {
  await page.goto(launchUrl)
  await expect(page.getByRole('heading', { name: 'Posts', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(page.url()).not.toContain('token=')
  await page.getByRole('searchbox').fill('absent')
  await expect(page.getByText('No posts match these filters.')).toBeVisible()
  const create = page.getByRole('link', { name: 'New post', exact: true })
  await expect(create.locator('svg[aria-hidden="true"]')).toBeVisible()
  await create.click()
  const metadata = page.getByRole('tab', { name: 'Metadata' })
  const content = page.getByRole('tab', { name: 'Content' })
  await expect(metadata).toHaveAttribute('aria-selected', 'true')
  await page.getByLabel('Title', { exact: true }).fill('New article')
  await content.click()
  await expect(page.getByLabel('Route path')).toBeHidden()
  await page.getByRole('button', { name: 'Create post' }).click()
  await expect(page.getByRole('alert')).toContainText('Check the highlighted fields')
  await expect(page.getByRole('alert')).toBeFocused()
  await expect(metadata).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Route path')).toBeVisible()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('New article')
  await page.getByLabel('Summary', { exact: true }).fill('A summary')
  await page.getByLabel('Route path').fill('welcome')
  await content.click()
  await page.getByRole('button', { name: 'Create post' }).click()
  await expect(page.getByRole('alert')).toContainText('duplicate post route.path')
  await expect(metadata).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('A summary')
  await page.getByLabel('Route path').fill('notes/new')
  await expect(page.getByLabel('Content path')).toHaveValue('notes/new.md')
  await page.getByLabel('Tags', { exact: true }).fill('test')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await content.click()
  await page.getByLabel('Article content').fill('# New article\n\nHello')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'New article' })).toBeVisible()
  await metadata.click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('New article')
  await content.click()
  await expect(page.getByLabel('Article content')).toHaveValue('# New article\n\nHello')
  await expect(page.getByRole('button', { name: 'Split' })).toHaveAttribute('aria-pressed', 'true')
  await expect(fs.stat(path.join(root, 'notes/new.md'))).rejects.toHaveProperty('code', 'ENOENT')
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

test('keeps save preferences between editors and only prompts for a custom commit', async ({ page }) => {
  seedGit()
  const head = git('rev-parse', 'HEAD')
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  await page.getByText('Save options', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Default to Save and commit' }).check()
  await page.getByRole('checkbox', { name: 'Custom commit message' }).check()
  await page.reload()

  const editor = page.getByLabel('Article content')
  await editor.fill('# My pending draft')
  const saveAndCommit = page.getByRole('button', { name: 'Save and commit', exact: true })
  await saveAndCommit.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Commit message')).toBeFocused()
  await dialog.getByLabel('Commit message').press('Escape')
  await expect(saveAndCommit).toBeFocused()
  expect(git('status', '--porcelain')).toBe('')
  await editor.press('Control+s')
  await expect(page.getByText('Saved · pending commit', { exact: true }).first()).toBeVisible()
  expect(await fs.readFile(path.join(root, 'posts/welcome.md'), 'utf8')).toBe('# My pending draft')
  expect(git('rev-parse', 'HEAD')).toBe(head)

  await editor.fill('# Draft after saving')
  await saveAndCommit.click()
  await dialog.getByLabel('Commit message').fill('My commit')
  await dialog.getByRole('button', { name: 'Save and commit' }).click()
  await expect(page.getByRole('alert')).toContainText('These files already have pending changes.')
  await expect(editor).toHaveValue('# Draft after saving')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  await page.getByText('Save options', { exact: true }).click()
  await page.getByRole('button', { name: 'Save only' }).click()
  await expect(saveAndCommit).toBeDisabled()
  expect(await fs.readFile(path.join(root, 'posts/welcome.md'), 'utf8')).toBe('# Draft after saving')
})

test('shows blog and post history and compares against disk without changing the draft', async ({ page }) => {
  seedGit()
  const remote = path.join(root, '.git', 'test-remote')
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', remote])
  git('remote', 'add', 'origin', remote)
  git('push', '-qu', 'origin', 'main')
  const remoteHead = git('rev-parse', 'HEAD')
  await fs.writeFile(path.join(root, 'posts/welcome.md'), '# Local commit')
  git('add', 'posts/welcome.md')
  git('commit', '-qm', 'Local commit')
  const queries = new Map<string, number>()
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    queries.set(pathname, (queries.get(pathname) ?? 0) + 1)
  })
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Versions' }).click()
  await page.getByRole('link', { name: 'Commit history' }).click()
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible()
  const initial = page.getByRole('listitem').filter({ hasText: 'Initial' })
  await expect(initial.getByText('Upstream HEAD', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Local commit' }).getByText('Upstream HEAD')).toHaveCount(0)
  await expect(page.getByText('origin/main', { exact: true })).toBeVisible()
  await expect(initial.locator('code')).toHaveText(remoteHead.slice(0, 8))
  await page.getByRole('link', { name: 'Pending changes' }).click()
  await page.getByRole('link', { name: 'Commit history' }).click()
  await expect(initial.getByText('Upstream HEAD', { exact: true })).toBeVisible()
  expect(queries.get('/api/v1/git/log')).toBe(1)
  await page.getByRole('link', { name: 'Posts' }).click()
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  const editor = page.getByLabel('Article content')
  await editor.fill('# Not saved')
  await fs.writeFile(path.join(root, 'posts/welcome.md'), '# Already on disk')
  await page.getByRole('tab', { name: 'Metadata' }).press('End')
  await expect(page.getByRole('tab', { name: 'History' })).toBeFocused()
  await expect(initial.getByText('Upstream HEAD', { exact: true })).toBeVisible()
  expect(queries.get('/api/v1/git/remote-head')).toBe(1)
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(initial.getByText('Upstream HEAD', { exact: true })).toBeVisible()
  expect(queries.get('/api/v1/git/remote-head')).toBe(2)
  const compare = initial.getByRole('button', { name: 'Compare with saved version' })
  await expect(compare.locator('svg')).toBeVisible()
  await compare.hover()
  await expect(compare.getByText('Compare with saved version', { exact: true })).toBeVisible()
  await compare.click()
  await expect(compare).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('# Already on disk', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'History' }).press('Home')
  await expect(editor).toHaveValue('# Not saved')
  await page.getByRole('tab', { name: 'History' }).click()
  await compare.click()
  await expect(page.getByText('# Already on disk', { exact: true })).toBeVisible()
  expect(queries.get('/api/v1/git/remote-head')).toBe(2)
  const queryCount = (suffix: string) => [...queries].find(([pathname]) => pathname.startsWith('/api/v1/posts/') && pathname.endsWith(suffix))?.[1]
  expect(queryCount('/log')).toBe(2)
  expect(queryCount('/diff')).toBe(1)
})

test('reviews and commits saved files without pulling in unrelated staged work', async ({ page }) => {
  seedGit()
  const head = git('rev-parse', 'HEAD')
  await fs.writeFile(path.join(root, 'notes.txt'), 'unrelated')
  git('add', 'notes.txt')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  const editor = page.getByLabel('Article content')
  await editor.fill('# Saved for versioning')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('link', { name: 'Saved · pending commit' }).click()
  const dismiss = page.getByRole('button', { name: 'Dismiss', exact: true })
  await dismiss.press('Enter')
  await expect(dismiss).toHaveCount(0)
  const modified = page.getByRole('img', { name: 'Modified', exact: true })
  await expect(modified).toHaveCount(2)
  await expect(modified.first()).toBeVisible()
  await page.getByText('posts/welcome.md', { exact: true }).click()
  await expect(page.getByText('+# Saved for versioning', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const commit = page.getByRole('button', { name: 'Commit changes' })
  await commit.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await expect(dialog).toContainText('albaz: update blog data')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(git('rev-parse', 'HEAD')).toBe(head)

  await commit.click()
  await fs.writeFile(path.join(root, 'posts/welcome.md'), '# Changed after review')
  await dialog.getByRole('button', { name: 'Commit changes' }).click()
  await expect(page.getByRole('alert')).toContainText('The files or branch changed')
  expect(git('rev-parse', 'HEAD')).toBe(head)

  await page.getByRole('link', { name: 'Posts' }).click()
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  await page.getByText('Save options', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Custom commit message' }).check()
  await page.getByRole('link', { name: 'Versions' }).click()
  await commit.click()
  await expect(dialog.getByRole('button', { name: 'Commit changes' })).toBeDisabled()
  await dialog.getByLabel('Commit message').fill('My reviewed update')
  await dialog.getByRole('button', { name: 'Commit changes' }).click()
  await expect(page.getByText('No pending blog changes.')).toBeVisible()
  expect(git('log', '-1', '--format=%s')).toBe('My reviewed update')
  expect(git('diff', '--cached', '--name-only')).toBe('notes.txt')
})

test('keeps raw HTML preview isolated and supports a narrow light-mode layout', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto(launchUrl)
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByRole('link', { name: 'New post', exact: true }).click()
  await page.getByRole('combobox', { name: 'Media type' }).click()
  await page.getByRole('option', { name: 'HTML' }).click()
  await page.getByRole('tab', { name: 'Content' }).click()
  await page.getByLabel('Article content').fill('<h1>HTML preview</h1><script>document.querySelector("h1").textContent = "Script ran"</script>')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'HTML preview' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

test('uses compact themed controls and switches editor tabs by keyboard', async ({ page }) => {
  execFileSync('git', ['init', '-q', root])
  await page.goto(launchUrl)
  const nav = page.getByRole('navigation', { name: 'Admin navigation' })
  await expect(nav.getByRole('link')).toHaveCount(2)
  await expect(page.getByRole('banner')).not.toContainText('Albaz Frontend Fixture')
  await expect(page.getByRole('complementary')).not.toContainText('Manual commit')
  const sort = page.getByRole('combobox', { name: 'Sort by' })
  const search = page.getByRole('searchbox')
  const focus = () => page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!)
    return [style.outlineColor, style.outlineWidth, style.outlineOffset]
  })
  await search.focus()
  const inputFocus = await focus()
  await sort.focus()
  expect(await focus()).toEqual(inputFocus)
  const refresh = page.getByRole('button', { name: 'Refresh' })
  expect((await sort.boundingBox())?.height).toBe((await refresh.boundingBox())?.height)
  await refresh.hover()
  const tip = refresh.getByText('Refresh', { exact: true })
  await expect(tip).toBeVisible()
  const buttonBox = (await refresh.boundingBox())!
  const tipBox = (await tip.boundingBox())!
  expect(tipBox.x + tipBox.width / 2).toBeCloseTo(buttonBox.x + buttonBox.width / 2, 0)
  expect(tipBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height)
  await sort.press('Enter')
  await sort.press('End')
  await sort.press('Escape')
  await expect(sort).toContainText('Last updated')
  await sort.press('ArrowDown')
  await sort.press('ArrowDown')
  await sort.press('Enter')
  await expect(sort).toContainText('Created')
  await sort.press('Enter')
  await sort.press('Tab')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  const listedTag = page.locator('.tag').filter({ hasText: 'fixture' })
  const listedHeight = (await listedTag.boundingBox())!.height
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  const metadata = page.getByRole('tab', { name: 'Metadata' })
  const content = page.getByRole('tab', { name: 'Content' })
  const summary = page.getByRole('group', { name: 'Post summary' })
  const fields = page.locator('fieldset[aria-label="Post metadata"]')
  await expect(content).toHaveAttribute('aria-selected', 'true')
  await expect(summary).toContainText('/welcome')
  await expect(summary.getByText('fixture', { exact: true })).toBeVisible()
  await expect(fields).toBeHidden()
  await page.getByText('Save options', { exact: true }).click()
  const checkbox = page.getByRole('checkbox', { name: 'Default to Save and commit' })
  await checkbox.focus()
  await checkbox.press('Space')
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toHaveCSS('appearance', 'none')
  await expect(page.getByRole('textbox', { name: 'Commit message', exact: true })).toHaveCount(0)
  await content.press('ArrowRight')
  await expect(metadata).toBeFocused()
  await expect(metadata).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Article content')).toBeHidden()
  await expect(fields.getByText('posts/welcome.md', { exact: true })).toBeVisible()
  await expect(fields.getByRole('textbox', { name: 'Content path' })).toHaveCount(0)
  const tag = page.getByRole('button', { name: 'Remove tag fixture' })
  const editableTag = tag.locator('..')
  expect((await editableTag.boundingBox())!.height).toBe(listedHeight)
  await expect(editableTag).toHaveCSS('border-top-left-radius', '999px')
  await tag.hover()
  const pill = (await editableTag.boundingBox())!
  const circle = (await tag.locator('.tag-remove-circle').boundingBox())!
  expect(circle.height).toBe(pill.height)
  expect(circle.width).toBe(circle.height)
  expect(circle.x + circle.width).toBe(pill.x + pill.width)
  expect(await tag.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return getComputedStyle(el, '::before').height === '24px'
      && document.elementFromPoint(rect.left + rect.width / 2, rect.top - .5) === el
  })).toBe(true)
  await tag.press('Enter')
  await expect(page.getByLabel('Tags', { exact: true })).toBeFocused()
  await metadata.press('Home')
  await expect(content).toBeFocused()
  await expect(fields).toBeHidden()
  await expect(summary.getByText('fixture', { exact: true })).toHaveCount(0)
  await page.getByText('Save options', { exact: true }).click()
  await expect(checkbox).toBeChecked()
  await expect(page.getByRole('button', { name: 'Remove post' })).toBeDisabled()
  await expect(page.getByLabel('Article content')).toBeVisible()
})

test('aligns split panes and mirrors their relative scroll position both ways', async ({ page }) => {
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  const source = page.getByLabel('Article content')
  await source.fill(Array.from({ length: 120 }, (_, i) => `## Section ${i + 1}\n\nSome text.`).join('\n\n'))
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const frame = page.locator('iframe')
  await expect(frame.contentFrame().getByRole('heading', { name: 'Section 120', exact: true })).toBeAttached()
  const sourceBox = (await source.boundingBox())!
  const previewBox = (await frame.boundingBox())!
  expect(sourceBox.y).toBe(previewBox.y)
  expect(sourceBox.height).toBe(previewBox.height)

  const progress = () => page.evaluate(() => {
    const textarea = document.querySelector<HTMLTextAreaElement>('.source')!
    const preview = document.querySelector('iframe')!.contentDocument!.scrollingElement!
    const fraction = (element: Element) => element.scrollTop / (element.scrollHeight - element.clientHeight)
    return { source: fraction(textarea), preview: fraction(preview) }
  })
  await source.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) * .6 })
  await expect.poll(async () => (await progress()).preview).toBeCloseTo(.6, 2)
  await frame.evaluate(el => {
    const scroller = (el as HTMLIFrameElement).contentDocument!.scrollingElement!
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * .25
  })
  await expect.poll(async () => (await progress()).source).toBeCloseTo(.25, 2)
})

test('keeps the dark theme and supports the desktop editor layout', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(launchUrl)
  await page.getByRole('link', { name: 'Welcome to Albaz' }).click()
  await expect(page.getByLabel('Article content')).toBeInViewport()
  await expect(page.getByRole('heading', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim())).toBe('#242424')
})

test('serves the same app and API through development middleware', async ({ page }) => {
  await page.goto(launchUrl)
  await expect(page.getByRole('link', { name: 'Welcome to Albaz' })).toBeVisible()
  expect(await page.evaluate(() => [...document.scripts].some(script => script.src.includes('/@vite/client')))).toBe(true)
})

test.describe('Chinese interface', () => {
  test.use({ locale: 'zh-CN', viewport: { width: 375, height: 812 }, timezoneId: 'UTC' })

  test('follows browser language, translates errors, and switches without losing the draft', async ({ page }) => {
    await page.goto(new URL('/', launchUrl).href)
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
    await expect(page).toHaveTitle('Albaz 管理端')
    await expect(page.getByRole('combobox', { name: '语言' })).toHaveText('中文')
    await page.getByLabel('会话令牌').fill('invalid')
    await page.getByRole('button', { name: '连接', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('会话令牌无效或已过期')

    const token = new URLSearchParams(new URL(launchUrl).hash.split('?')[1]).get('token')!
    await page.getByLabel('会话令牌').fill(token)
    await page.getByRole('button', { name: '连接', exact: true }).click()
    await expect(page.getByRole('heading', { name: '文章', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
    await expect(page.getByText('1 篇文章 · 所有正文均与本地清单一致')).toBeVisible()
    await expect(page.locator('time')).toHaveText('2026/7/23')
    await page.getByRole('link', { name: '新建文章', exact: true }).click()
    const title = page.getByLabel('标题', { exact: true })
    await title.fill('双语测试')
    await page.getByRole('tab', { name: '正文' }).click()
    const split = page.getByRole('button', { name: '分屏', exact: true })
    await page.getByRole('button', { name: '预览', exact: true }).press('Tab')
    await expect(split).toBeFocused()
    await expect(split.getByText('分屏', { exact: true })).toBeVisible()
    await split.press('Escape')
    await expect(split.getByText('分屏', { exact: true })).toBeHidden()
    await page.getByLabel('文章正文').fill('# 草稿')
    await page.getByRole('button', { name: '创建文章' }).click()
    await expect(page.getByRole('alert')).toHaveText('请修改标出的字段后再保存。')
    await expect(page.getByText('请输入安全的 POSIX 相对路径。').first()).toBeVisible()

    const language = page.getByRole('combobox', { name: '语言' })
    await language.press('Enter')
    await expect(page.getByRole('option', { name: '中文' })).toHaveAttribute('aria-selected', 'true')
    await language.press('ArrowDown')
    await language.press('Enter')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('tab', { name: 'Metadata' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('alert')).toHaveText('Check the highlighted fields before saving.')
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('双语测试')
    await page.getByRole('tab', { name: 'Content' }).click()
    await expect(page.getByLabel('Article content')).toHaveValue('# 草稿')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'New post' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveText('English')
  })
})
