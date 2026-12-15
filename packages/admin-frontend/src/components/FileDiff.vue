<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import type { CommitFile, PendingVersionCommit } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdminI18n, type UiMessage } from '../i18n'
import AppIcon from './AppIcon.vue'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{
  file: CommitFile
  patch?: string
  loadPatch?: (path: string) => Promise<{ patch: string }>
  blocked?: PendingVersionCommit['files'][number]['blocked']
}>()
const { t, describeError, message } = useAdminI18n()
const patch = ref(props.patch)
const loading = ref(false)
const error = shallowRef<UiMessage>()
const labels = { added: 'fileAdded', removed: 'fileDeleted', modified: 'fileModified' } as const
const load = async (event: Event) => {
  if (! (event.currentTarget as HTMLDetailsElement).open || ! props.loadPatch || loading.value || patch.value !== undefined || error.value) return
  loading.value = true
  try { patch.value = (await props.loadPatch(props.file.path)).patch }
  catch (cause) {
    error.value = cause instanceof ApiError && ['git_path_invalid', 'git_path_alias', 'git_ignored_path'].includes(cause.code)
      ? message('workspaceDiffUnavailable') : describeError(cause)
  }
  finally { loading.value = false }
}
</script>

<template>
  <details @toggle="load">
    <summary>
      <AppIcon v-if="! blocked" :name="`diff-${file.kind}`" :label="t(labels[file.kind])" :class="file.kind" />
      <code>{{ file.path }}</code>
      <small v-if="blocked" class="muted">{{ t(blocked === 'staged' ? 'stagedFile' : 'unsupportedFile') }}</small>
    </summary>
    <p v-if="blocked" class="muted">{{ t(blocked === 'staged' ? 'stagedFileHelp' : 'unsupportedFileHelp') }}</p>
    <p v-else-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="error" role="alert" class="error">{{ error() }}</p>
    <UnifiedDiff v-else-if="patch !== undefined" :key="file.path" :label="file.path" :patch="patch" />
  </details>
</template>

<style scoped>
summary { cursor: pointer; }
details[open] > summary { margin-block-end: .5rem; }
small { margin-inline-start: .65rem; }
svg { margin-inline: .2rem; vertical-align: -.15em; }
.added { color: var(--success); }
.removed { color: var(--danger); }
.modified { color: var(--warning); }
</style>
