<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { CommitVersions, FileStaging } from '@albaz/schema'
import type { CommitFile, PendingVersionCommit } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdminI18n, type UiMessage } from '../i18n'
import AppIcon from './AppIcon.vue'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{
  file: CommitFile
  title?: string
  patch?: string
  loadPatch?: (path: string) => Promise<{ patch: string }>
  blocked?: PendingVersionCommit['files'][number]['blocked']
  staging?: FileStaging
  standalone?: boolean
  disabled?: boolean
}>()
defineEmits<{ commit: [version: CommitVersions[number]['version']] }>()
const views = ['stagedDiff', 'unstagedDiff', 'allDiff'] as const
const view = ref<typeof views[number]>('stagedDiff')
const partial = computed(() => props.staging?.state === 'partial')
const { t, describeError, message } = useAdminI18n()
const patch = ref(props.patch)
const visiblePatch = computed(() => ! partial.value || view.value === 'allDiff' ? patch.value
  : view.value === 'stagedDiff' ? props.staging?.stagedPatch : props.staging?.unstagedPatch)
const loading = ref(false)
const open = ref(false)
const error = shallowRef<UiMessage>()
const labels = { added: 'fileAdded', removed: 'fileDeleted', modified: 'fileModified' } as const
const load = async (event: Event) => {
  open.value = (event.currentTarget as HTMLDetailsElement).open
  if (! open.value || ! props.loadPatch || loading.value || patch.value !== undefined || error.value) return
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
      <template v-if="title">{{ title }} · </template>
      <AppIcon v-else-if="! blocked" :name="`diff-${file.kind}`" :label="t(labels[file.kind])" :class="file.kind" />
      <code>{{ file.path }}</code>
      <small v-if="blocked" class="muted">{{ t('unsupportedFile') }}</small>
      <small v-else-if="staging" :class="partial ? 'modified' : 'muted'">{{ t(partial ? 'partialFile' : 'stagedFile') }}</small>
    </summary>
    <p v-if="blocked" class="muted">{{ t(blocked === 'shared-index' ? 'sharedIndexHelp' : 'unsupportedFileHelp') }}</p>
    <p v-else-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="error" role="alert" class="error">{{ error() }}</p>
    <template v-else-if="open && patch !== undefined">
      <div v-if="partial" class="button-group" role="group" :aria-label="t('fileDiff')">
        <button v-for="item in views" :key="item" type="button" :aria-pressed="view === item" @click="view = item">{{ t(item) }}</button>
      </div>
      <UnifiedDiff v-if="visiblePatch" :key="file.path" :label="file.path" :patch="visiblePatch" />
      <p v-else class="muted">{{ t('sameAsHead') }}</p>
      <div v-if="partial && standalone" class="actions">
        <button type="button" :disabled="disabled" @click="$emit('commit', 'staged')">{{ t('commitStaged') }}</button>
        <button type="button" :disabled="disabled || ! patch" @click="$emit('commit', 'worktree')">{{ t('commitWorktree') }}</button>
      </div>
    </template>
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
.button-group { margin-bottom: .6rem; }
.button-group button { font-size: .85rem; }
.actions { margin-top: .6rem; }
</style>
