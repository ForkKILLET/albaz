import { ref, shallowRef, type Ref } from 'vue'
import type { VersionCommitResult } from '@albaz/admin-core/models'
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
  const { toast, customCommitMessage } = useAdmin()
  const { message, describeError } = useAdminI18n()
  const committing = ref(false)
  const activeFile = ref('')
  const confirmingFile = shallowRef<{ path: string, run: (summary?: string) => Promise<VersionCommitResult> }>()
  const run = async (perform: () => Promise<VersionCommitResult>, file = '') => {
    if (busy.value) return
    busy.value = committing.value = true
    activeFile.value = file
    toast.value = error.value = undefined
    try {
      const result = await perform()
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
    if (file) void run(() => file.run(summary), file.path)
  }
  const requestFile = (path: string, perform: (summary?: string) => Promise<VersionCommitResult>) => {
    if (busy.value) return
    confirmingFile.value = { path, run: perform }
    if (! customCommitMessage.value) confirmFile()
  }
  return { run, committing, activeFile, confirmingFile, requestFile, confirmFile }
}
