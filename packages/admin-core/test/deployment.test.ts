import { describe, expect, it, vi } from 'vitest'
import { checkPublication, compareBlogs, comparePost, discoverDataEndpoint, HttpBlogReader, revisionOf } from '../src/index'
import type { BlogReader } from '../src/index'
import type { ManifestPostV1, ManifestV1 } from '@albaz/schema'

const post = (id: string, text: string, file = `${id}.md`): ManifestPostV1 => ({
  id, route: { path: id }, title: id, summary: '', tags: [],
  createdAt: '2026-07-30T00:00:00Z', updatedAt: '2026-07-30T00:00:00Z',
  content: { path: file, mediaType: 'text/markdown', revision: revisionOf(text) },
})
const manifest = (posts: ManifestPostV1[]): ManifestV1 => ({ version: 1, blog: { title: 'Blog' }, posts })
const reader = (posts: ManifestPostV1[], files: Record<string, string | Uint8Array>): BlogReader => ({
  async readManifest() { const value = manifest(posts); return { manifest: value, revision: revisionOf(JSON.stringify(value)) } },
  async readContent(path) { if (!(path in files)) throw new Error('Missing content'); return { text: String(files[path]), revision: revisionOf(files[path]) } },
  async readDependencyRevision(path) { return path in files ? revisionOf(files[path]) : null },
})

describe('deployment comparison', () => {
  it('confirms once shared dependencies match the published snapshot byte for byte', async () => {
    const dep = [{ path: 'cover.png', source: 'manual' }] as const
    const posts = [post('a', 'a'), post('b', 'b')].map(entry => ({ ...entry, content: { ...entry.content, dependencies: [...dep] } }))
    const bodies = { 'a.md': 'a', 'b.md': 'b' }
    const expected = reader(posts, { ...bodies, 'cover.png': Uint8Array.of(255) })
    const stale = reader(posts, { ...bodies, 'cover.png': Uint8Array.of(254) })
    const remoteRead = vi.spyOn(stale, 'readDependencyRevision')
    expect(await checkPublication(expected, stale)).toMatchObject({ state: 'pending', dependencies: { count: 1, issues: [{ path: 'cover.png', state: 'changed' }] } })
    expect(remoteRead).toHaveBeenCalledExactlyOnceWith('cover.png')
    expect(await checkPublication(expected, reader(posts, bodies))).toMatchObject({ state: 'pending', dependencies: { issues: [{ state: 'missing' }] } })
    remoteRead.mockRejectedValueOnce(new Error('Network unavailable'))
    expect(await checkPublication(expected, stale)).toMatchObject({ state: 'unknown', dependencies: { issues: [{ state: 'unknown' }] } })
    expect(await checkPublication(expected, expected)).toMatchObject({ state: 'confirmed', dependencies: { count: 1, issues: [] } })
    expect(await checkPublication(expected, reader([post('a', 'a'), post('b', 'b')], bodies))).toMatchObject({
      state: 'pending', report: { manifestMatches: false }, dependencies: { issues: [{ path: 'cover.png', state: 'missing' }] },
    })
  })
  it('compares stable IDs, metadata and actual local content, not timestamps alone', async () => {
    const a = post('a', 'a')
    const b = post('b', 'b', 'old/b.md')
    const c = post('c', 'c')
    const d = post('d', 'd')
    const local = reader([a, { ...b, content: { ...b.content, path: 'new/b.md' } }, c], { 'a.md': 'a', 'new/b.md': 'edited', 'c.md': 'c' })
    const remote = reader([a, b, d], { 'a.md': 'a', 'old/b.md': 'b', 'd.md': 'd' })
    const readContent = vi.spyOn(remote, 'readContent')
    const report = await compareBlogs(local, remote)
    expect(report.posts.map(entry => [entry.post.id, entry.deployment.state])).toEqual([['a', 'published'], ['b', 'changed'], ['c', 'unpublished'], ['d', 'remote-only']])
    expect(report.posts[1].deployment.differences).toEqual(['content.path', 'content.revision'])
    expect(readContent).not.toHaveBeenCalled()
    const diff = await comparePost(local, remote, 'b')
    expect(diff.remote?.content.text).toBe('b')
    expect(diff.local?.content.text).toBe('edited')
  })

  it('downloads missing revisions and verifies mismatches on request', async () => {
    const a = post('a', 'a')
    const local = reader([a], { 'a.md': 'a' })
    const remote = reader([{ ...a, content: { ...a.content, revision: undefined } }], { 'a.md': 'a' })
    expect((await compareBlogs(local, remote)).posts[0].deployment).toMatchObject({ state: 'published', remoteRevisionSource: 'content' })
    expect((await compareBlogs(local, reader([a], { 'a.md': 'wrong' }), { verify: true })).posts[0].deployment.state).toBe('unknown')
    expect((await compareBlogs(local, reader([a], {}), { verify: true })).posts[0].deployment.state).toBe('unknown')
  })

  it('does not classify remote manifest failure as unpublished', async () => {
    const remote = new HttpBlogReader('https://example.test/data', async () => new Response('', { status: 503 }))
    const report = await compareBlogs(reader([post('a', 'a')], { 'a.md': 'a' }), remote)
    expect(report.error).toContain('503')
    expect(report.posts[0].deployment.state).toBe('unknown')
    const legacy = new HttpBlogReader('https://example.test/data', async () => Response.json({ posts: [] }))
    const outdated = await compareBlogs(reader([post('a', 'a')], { 'a.md': 'a' }), legacy)
    expect(outdated.error).toContain('unversioned')
    expect(outdated.posts[0].deployment.state).toBe('unknown')
  })

  it('discovers relative data endpoints and hashes exact remote bytes', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ version: 1, dataEndpoint: './data' })).mockResolvedValueOnce(Response.json(manifest([]))).mockResolvedValueOnce(new Response('a\r\n'))
    const endpoint = await discoverDataEndpoint('https://example.test/blog/', fetcher)
    expect(endpoint).toBe('https://example.test/blog/data/')
    const remote = new HttpBlogReader(endpoint, fetcher)
    expect((await remote.readManifest()).manifest.posts).toEqual([])
    expect(await remote.readContent('a space.md')).toEqual({ text: 'a\r\n', revision: revisionOf('a\r\n') })
    expect(fetcher.mock.calls.map(call => String(call[0]))).toEqual(['https://example.test/blog/@albaz/runtime.json', 'https://example.test/blog/data/@albaz/index.json', 'https://example.test/blog/data/a%20space.md'])
  })
})
