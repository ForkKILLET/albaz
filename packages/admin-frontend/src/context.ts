import { inject, type InjectionKey, type Ref, type ShallowRef } from 'vue'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import type { AdminCapabilities } from '@albaz/schema'
import type { AdminClient } from './api'
import type { UiMessage } from './i18n'
import type { createDraftStore } from './drafts'

export interface AdminContext {
  client: AdminClient
  snapshot: ShallowRef<BlogSnapshot | null>
  capabilities: ShallowRef<AdminCapabilities | null>
  commitOnSave: Ref<boolean>
  customCommitMessage: Ref<boolean>
  editorLayout: Ref<'source' | 'preview' | 'split' | undefined>
  typstRenderer: Ref<'html' | 'svg'>
  drafts: ReturnType<typeof createDraftStore>
  refresh(): Promise<void>
  notice: ShallowRef<UiMessage | undefined>
  toast: ShallowRef<UiMessage | undefined>
  toastTarget: ShallowRef<HTMLElement | undefined>
}

export const adminContext: InjectionKey<AdminContext> = Symbol('admin')
export const sessionContext: InjectionKey<{
  canRemember: boolean
  remembered: boolean
  busy: boolean
  updatePairing(): Promise<void>
}> = Symbol('admin-session')

export const useSession = () => {
  const session = inject(sessionContext)
  if (! session) throw new Error('Missing session context')
  return session
}

export const useAdmin = () => {
  const context = inject(adminContext)
  if (! context) throw new Error('Missing admin context')
  return context
}
