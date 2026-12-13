import { shallowRef } from 'vue'
import type { PostSnapshot } from '@albaz/admin-core/models'
import { ArticleDraft, DraftWrite, draftKey, draftKeyName, metadataForDraft, type DraftKey } from '@albaz/schema'
import { ApiError, type AdminClient } from './api'

export type { ArticleDraft }
export const draftBase = (snapshot: PostSnapshot) => ({
  metadata: metadataForDraft(snapshot.post), contentRevision: snapshot.content.revision,
})
export const draftConflicts = (base: ArticleDraft['base'], current: PostSnapshot): boolean => {
  const next = draftBase(current)
  return !! base && (base.contentRevision !== next.contentRevision
    || JSON.stringify(base.metadata) !== JSON.stringify(next.metadata))
}

const isConflict = (cause: unknown) => cause instanceof ApiError && cause.code === 'draft_conflict'
export const createDraftStore = (workspace: () => string | undefined, client: AdminClient) => {
  const keys = shallowRef(new Set<string>())
  const volatile = new Map<string, DraftWrite>()
  const keyFor = (key: DraftKey) => `albaz.admin.${workspace()}.draft.${draftKeyName(key)}`
  const backupKey = (key: DraftKey) => keyFor(key).replace('.draft.', '.draft-backup.')
  const readLocal = (key: string): unknown => {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') }
    catch { return null }
  }
  const backup = (key: DraftKey) => {
    const name = backupKey(key)
    return volatile.get(name) ?? DraftWrite.safeParse(readLocal(name)).data
  }
  const legacy = (key: DraftKey) => ArticleDraft.safeParse(readLocal(keyFor(key))).data
  const clearLocal = (key: DraftKey) => {
    volatile.delete(backupKey(key))
    try { localStorage.removeItem(backupKey(key)); localStorage.removeItem(keyFor(key)) }
    catch { /* Storage unavailable. */ }
  }
  const stash = (key: DraftKey, input: DraftWrite) => {
    volatile.set(backupKey(key), input)
    try { localStorage.setItem(backupKey(key), JSON.stringify(input)); return true }
    catch { return false }
  }
  const write = async (key: DraftKey, input: DraftWrite) => {
    const record = await client.writeDraft(key, input)
    const name = draftKeyName(key)
    const next = new Set(keys.value)
    if (record) next.add(name)
    else next.delete(name)
    keys.value = next
    // Don't clear a newer snapshot stashed while this request was in flight.
    const pending = backup(key)
    if (! pending || JSON.stringify(pending) === JSON.stringify(input)) clearLocal(key)
    return record?.revision ?? null
  }
  return {
    async refresh() { keys.value = new Set((await client.draftKeys()).map(draftKeyName)) },
    has(id?: string, importPath?: string) {
      const key = draftKey(id, importPath)
      return keys.value.has(draftKeyName(key)) || !! (backup(key)?.value ?? legacy(key))
    },
    async load(key: DraftKey): Promise<{ value?: ArticleDraft, revision: string | null, conflict?: boolean, offline?: boolean }> {
      const old = legacy(key)
      const pending = backup(key) ?? (old ? { expected: null, value: old } : undefined)
      let current
      try { current = await client.readDraft(key) }
      catch { return { value: pending?.value ?? undefined, revision: pending?.expected ?? null, offline: true } }
      const revision = current?.revision ?? null
      if (! pending) return { value: current?.value, revision }
      if (revision !== pending.expected) {
        if (JSON.stringify(current?.value ?? null) === JSON.stringify(pending.value)) {
          clearLocal(key)
          return { value: current?.value, revision }
        }
        return { value: pending.value ?? undefined, revision: pending.expected, conflict: true }
      }
      try { return { value: pending.value ?? undefined, revision: await write(key, pending) } }
      catch (cause) {
        return { value: pending.value ?? undefined, revision: pending.expected, conflict: isConflict(cause), offline: ! isConflict(cause) }
      }
    },
    stash,
    write,
    clearLocal,
  }
}
