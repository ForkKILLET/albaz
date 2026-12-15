import { ref, shallowRef, type Ref } from 'vue'
import type { CommitScope, CommitVersions, FileStaging } from '@albaz/schema'
import { ApiError } from './api'
import { useAdmin } from './context'
import { useAdminI18n, type UiMessage } from './i18n'

export interface PendingItem {
  label: string
  asset?: string
  blocked?: boolean
  shared?: boolean
  staging?: FileStaging
}

export interface VersionChoice { path: string, label?: string, unchanged?: boolean }
export const versionChoices = (files: { path: string, staging?: FileStaging, patch?: string, label?: string }[]): VersionChoice[] =>
  files.filter(file => file.staging?.state === 'partial').map(({ path, label, patch }) => ({ path, label, unchanged: patch === '' }))

export const useCommitFlow = (busy: Ref<boolean>, error: Ref<UiMessage | undefined>, refresh: () => void | Promise<void>) => {
  const { client, toast, customCommitMessage } = useAdmin()
  const { message, describeError } = useAdminI18n()
  const committing = ref(false)
  const activeFile = ref('')
  type FileScope = Extract<CommitScope, { type: 'asset' | 'repository' | 'workspace-file' }>
  const confirmingFile = shallowRef<{ scope: FileScope, revision: string, choices?: VersionChoice[], versions?: CommitVersions }>()
  const run = async (scope: CommitScope, expectedRevision: string, summary?: string, versions?: CommitVersions) => {
    if (busy.value) return
    busy.value = committing.value = true
    activeFile.value = 'path' in scope ? scope.path : ''
    toast.value = error.value = undefined
    try {
      const result = await client.commitPending(scope, { expectedRevision, message: summary, versions })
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
  const confirmFile = (summary?: string, versions?: CommitVersions) => {
    const file = confirmingFile.value
    confirmingFile.value = undefined
    if (file) void run(file.scope, file.revision, summary, versions ?? file.versions)
  }
  const requestFile = (scope: FileScope, revision: string, staging?: FileStaging, version?: CommitVersions[number]['version']) => {
    if (busy.value) return
    const choices = version ? undefined : versionChoices([{ path: scope.path, staging }])
    confirmingFile.value = { scope, revision, choices, versions: version && [{ path: scope.path, version }] }
    if (! customCommitMessage.value && ! choices?.length) confirmFile()
  }
  return { run, committing, activeFile, confirmingFile, requestFile, confirmFile }
}
