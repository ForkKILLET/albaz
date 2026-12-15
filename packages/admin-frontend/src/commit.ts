import { ref, shallowRef, type Ref } from 'vue'
import type { CommitScope } from '@albaz/schema'
import { ApiError } from './api'
import { useAdmin } from './context'
import { useAdminI18n, type UiMessage } from './i18n'

export interface PendingItem {
  label: string
  asset?: string
  blocked?: boolean
  shared?: boolean
}

export const useCommitFlow = (busy: Ref<boolean>, error: Ref<UiMessage | undefined>, refresh: () => void | Promise<void>) => {
  const { client, toast, customCommitMessage } = useAdmin()
  const { message, describeError } = useAdminI18n()
  const committing = ref(false)
  const activeFile = ref('')
  type Asset = Extract<CommitScope, { type: 'asset' }>
  const confirmingFile = shallowRef<{ scope: Asset, revision: string }>()
  const run = async (scope: CommitScope, expectedRevision: string, summary?: string) => {
    if (busy.value) return
    busy.value = committing.value = true
    activeFile.value = scope.type === 'asset' ? scope.path : ''
    toast.value = error.value = undefined
    try {
      const result = await client.commitPending(scope, { expectedRevision, message: summary })
      toast.value = result.state === 'committed' ? message('commitCreated', { hash: result.hash?.slice(0, 8) ?? '' }) : message('noPendingChanges')
      await refresh()
    }
    catch (cause) {
      if (cause instanceof ApiError && ['git_commit_plan_stale', 'git_head_changed', 'git_index_changed'].includes(cause.code)) {
        await refresh()
        if (! error.value) error.value = message('pendingChanged')
      }
      else error.value = describeError(cause)
    }
    finally {
      busy.value = committing.value = false
      activeFile.value = ''
    }
  }
  const confirmFile = (summary?: string) => {
    const file = confirmingFile.value
    confirmingFile.value = undefined
    if (file) void run(file.scope, file.revision, summary)
  }
  const requestFile = (path: string, revision: string, post?: string) => {
    if (busy.value) return
    confirmingFile.value = { scope: post ? { type: 'asset', path, post } : { type: 'asset', path }, revision }
    if (! customCommitMessage.value) confirmFile()
  }
  return { run, committing, activeFile, confirmingFile, requestFile, confirmFile }
}
