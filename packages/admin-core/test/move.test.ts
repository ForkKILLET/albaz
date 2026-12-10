import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openFileSystemAdmin, revisionOf } from '../src/index'
import { rewriteMovedLinks } from '../src/markdown'

describe('content move', () => {
  let root: string
  const source = '[other](../other.md#heading "title")\n![image](<image file.png>)\n[ref][x]\n\n[x]: ../other.md\n\n`[code](../other.md)`\n'
  const other = '[source](folder/source.md?x=1#heading)\n'
  const time = '2026-07-30T00:00:00Z'
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-move-'))
    await fs.mkdir(path.join(root, '@albaz'))
    await fs.mkdir(path.join(root, 'folder'))
    await fs.writeFile(path.join(root, 'folder/source.md'), source)
    await fs.writeFile(path.join(root, 'other.md'), other)
    await fs.writeFile(path.join(root, '@albaz/index.json'), JSON.stringify({ version: 1, blog: { title: 'Blog' }, posts: [['source', 'folder/source.md', source], ['other', 'other.md', other]].map(([id, file, text]) => ({ id, route: { path: id }, title: id, summary: '', tags: [], createdAt: time, updatedAt: time, content: { path: file, mediaType: 'text/markdown', revision: revisionOf(text!) } })) }))
  })
  afterEach(async () => fs.rm(root, { recursive: true, force: true }))
  it('moves files and preserves link targets, timestamps and identities', async () => {
    const admin = await openFileSystemAdmin({ dataDir: root })
    const plan = await admin.planPostContentMove('source', 'new/deep/source.md')
    expect(plan.affectedPosts).toHaveLength(2)
    expect(await fs.readFile(path.join(root, 'folder/source.md'), 'utf8')).toBe(source)
    const result = await admin.movePostContent(plan)
    expect(result.changes).toContainEqual({ path: 'folder/source.md', kind: 'deleted' })
    await expect(fs.access(path.join(root, 'folder/source.md'))).rejects.toThrow()
    const moved = await admin.getPost('source')
    expect(moved.post).toMatchObject({ id: 'source', route: { path: 'source' }, updatedAt: time, content: { path: 'new/deep/source.md', revision: moved.content.revision } })
    expect(moved.content.text).toBe('[other](../../other.md#heading "title")\n![image](<../../folder/image%20file.png>)\n[ref][x]\n\n[x]: ../../other.md\n\n`[code](../other.md)`\n')
    expect((await admin.getPost('other')).content.text).toBe('[source](new/deep/source.md?x=1#heading)\n')
    expect((await admin.validate()).issues).toEqual([])
  })
  it('refuses an occupied destination or stale plan', async () => {
    const admin = await openFileSystemAdmin({ dataDir: root })
    await expect(admin.planPostContentMove('source', 'other.md')).rejects.toThrow()
    const plan = await admin.planPostContentMove('source', 'new.md')
    await fs.writeFile(path.join(root, 'new.md'), 'existing')
    await expect(admin.movePostContent(plan)).rejects.toThrow()
    await fs.unlink(path.join(root, 'new.md'))
    await fs.writeFile(path.join(root, 'other.md'), 'external edit')
    await expect(admin.movePostContent(plan)).rejects.toThrow()
    expect(await fs.readFile(path.join(root, 'folder/source.md'), 'utf8')).toBe(source)
  })
  it('keeps nested link labels, code and external links intact', () => {
    expect(rewriteMovedLinks('[![img](a.png)](b.md)\n[web](https://example.org)\n', 'old/a.md', 'new/a.md', 'old/a.md', 'new/a.md').text).toBe('[![img](../old/a.png)](../old/b.md)\n[web](https://example.org)\n')
  })
})
