import { describe, expect, it, vi } from 'vitest'
import type { PostSnapshot } from '@albaz/admin-core/models'
import { createAdminClient, ApiError } from '../src/api'
import { createCommand, draftChanges, postDraft, updateCommand } from '../src/editor'
import { readSession } from '../src/session'

const snapshot: PostSnapshot = {
  manifestRevision: 'manifest',
  post: {
    id: 'old/id', title: 'Hello', summary: '', tags: ['tag'], route: { path: 'hello' },
    createdAt: '2026-07-30T00:00:00Z', updatedAt: '2026-07-30T00:00:00Z',
    content: { path: 'hello.md', mediaType: 'text/markdown' },
  },
  content: { text: '# Hi', revision: 'content' },
}

describe('admin editor commands', () => {
  it('keeps scanned Typst packages in drafts and clears them on rescan', () => {
    const packages = ['@preview/example:1.2.3']
    const saved: PostSnapshot = { ...snapshot, post: { ...snapshot.post, content: {
      path: 'hello.typ', mediaType: 'text/typst', typst: { packages },
    } } }
    const draft = postDraft(saved)
    expect(draftChanges(draft, { dependencies: undefined, ...draft }).metadata).toBe(false)
    expect(createCommand('revision', draft).typstPackages).toEqual(packages)
    expect(updateCommand(saved, draft).patch).toEqual({})
    expect(updateCommand(saved, { ...draft, typstPackages: undefined }).patch).toEqual({ typstPackages: [] })
  })

  it('uses the original manifest revision and emits only changed fields', () => {
    const original = postDraft(snapshot)
    const draft = { ...original, title: 'New title' }
    expect(draftChanges(original, draft)).toEqual({ content: false, metadata: true })
    expect(draftChanges(original, { ...original, text: 'updated' })).toEqual({ content: true, metadata: false })
    expect(draftChanges(original, { ...original, tags: [...original.tags] })).toEqual({ content: false, metadata: false })
    expect(updateCommand(snapshot, draft)).toEqual({ expected: { manifestRevision: 'manifest' }, patch: { title: 'New title' } })
    expect(updateCommand(snapshot, { ...draft, text: 'updated' })).toEqual({
      expected: { manifestRevision: 'manifest', contentRevision: 'content' },
      patch: { title: 'New title', content: { text: 'updated' } },
    })
    expect(updateCommand(snapshot, { ...original, mediaType: 'text/html' }).patch.content).toEqual({ text: '# Hi', mediaType: 'text/html' })
    expect(createCommand('manifest', original)).toMatchObject({ expectedManifestRevision: 'manifest', content: { path: 'hello.md', text: '# Hi' } })
  })
  it('uses a Bearer token, stable encoded IDs and preserves API errors', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: { code: 'revision_conflict', message: 'Changed', details: { actualRevision: 'next' } } }, { status: 409 }))
    const client = createAdminClient('session', request)
    await expect(client.updatePost('old/id', updateCommand(snapshot, { ...postDraft(snapshot), text: 'new' }))).rejects.toMatchObject({ status: 409, code: 'revision_conflict', details: { actualRevision: 'next' } } satisfies Partial<ApiError>)
    expect(request).toHaveBeenCalledWith('/api/v1/posts/old%2Fid', expect.objectContaining({ method: 'PATCH', headers: { Authorization: 'Bearer session', 'Content-Type': 'application/json' } }))
  })
  it('removes only the launch token from the hash and reuses the session', () => {
    const values = new Map<string, string>()
    const storage = { getItem: (key: string) => values.get(key) ?? null }
    const result = readSession(new URL('http://localhost:1802/#/posts/old%2Fid?token=secret&view=source'), storage)
    expect(result.token).toBe('secret')
    expect(result.cleanUrl.href).toBe('http://localhost:1802/#/posts/old%2Fid?view=source')
    expect(readSession(result.cleanUrl, storage).token).toBe('')
    values.set('albaz.admin.token', 'secret')
    expect(readSession(result.cleanUrl, storage).token).toBe('secret')
  })
})
