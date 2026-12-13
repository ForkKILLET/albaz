import { inject, type InjectionKey, type Ref, type ShallowRef } from 'vue'
import type { BlogSnapshot, PostSnapshot } from '@albaz/admin-core/models'
import type { AdminCapabilities } from '@albaz/schema'
import type { AdminClient } from './api'
import type { UiMessage } from './i18n'
import type { PostDraft } from './editor'

export interface AdminContext {
  client: AdminClient
  snapshot: ShallowRef<BlogSnapshot | null>
  capabilities: ShallowRef<AdminCapabilities | null>
  commitOnSave: Ref<boolean>
  customCommitMessage: Ref<boolean>
  publicationDrafts: Map<string, { original: PostSnapshot, draft: PostDraft, tag: string }>
  refresh(): Promise<void>
  notice: ShallowRef<UiMessage | undefined>
}

export const adminContext: InjectionKey<AdminContext> = Symbol('admin')
export const useAdmin = () => {
  const context = inject(adminContext)
  if (! context) throw new Error('Missing admin context')
  return context
}
