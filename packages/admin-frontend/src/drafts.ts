import type { PostSnapshot } from '@albaz/admin-core/models'
import { postDraft, type PostDraft } from './editor'

export const draftBase = (snapshot: PostSnapshot) => {
  const { text: _, ...metadata } = postDraft(snapshot)
  return { metadata, contentRevision: snapshot.content.revision }
}

export interface ArticleDraft {
  draft: PostDraft
  tag: string
  contentPathEdited: boolean
  base?: ReturnType<typeof draftBase>
}

export const draftConflicts = (base: ArticleDraft['base'], current: PostSnapshot): boolean => {
  const next = draftBase(current)
  return !! base && (base.contentRevision !== next.contentRevision
    || JSON.stringify(base.metadata) !== JSON.stringify(next.metadata))
}

export const createDraftStore = (workspace: () => string | undefined) => {
  // If browser storage is unavailable, keep unsaved work across SPA navigation.
  const volatile = new Map<string, ArticleDraft | null>()
  const keyFor = (id?: string, importPath?: string) =>
    `albaz.admin.${workspace()}.draft.${importPath !== undefined ? `import.${importPath}` : id === undefined ? 'new' : `post.${id}`}`
  const read = (key: string) => volatile.has(key) ? volatile.get(key) : localStorage.getItem(key)
  return {
    has(id?: string, importPath?: string) {
      try { return !! read(keyFor(id, importPath)) }
      catch { return false }
    },
    load(id?: string, importPath?: string): ArticleDraft | undefined {
      try {
        const value = read(keyFor(id, importPath))
        return (typeof value === 'string' ? JSON.parse(value) as ArticleDraft : value) ?? undefined
      }
      catch { return undefined }
    },
    write(id: string | undefined, value: ArticleDraft | null, importPath?: string): boolean {
      const key = keyFor(id, importPath)
      try {
        if (value) localStorage.setItem(key, JSON.stringify(value))
        else localStorage.removeItem(key)
        volatile.delete(key)
        return true
      }
      catch {
        volatile.set(key, value)
        return false
      }
    },
  }
}
