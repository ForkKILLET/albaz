<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import type { CommitFile } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import AppIcon from './AppIcon.vue'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{ hash: string, file: CommitFile }>()
const { client } = useAdmin()
const { t, describeError } = useAdminI18n()
const patch = ref<string>()
const loading = ref(false)
const error = shallowRef<UiMessage>()
const labels = { added: 'fileAdded', removed: 'fileDeleted', modified: 'fileModified' } as const
const load = async (event: Event) => {
  if (! (event.currentTarget as HTMLDetailsElement).open || loading.value || patch.value !== undefined || error.value) return
  loading.value = true
  try { patch.value = (await client.commitPatch(props.hash, props.file.path)).patch }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}
</script>

<template>
  <details @toggle="load">
    <summary><AppIcon :name="`diff-${file.kind}`" :label="t(labels[file.kind])" :class="file.kind" /> <code>{{ file.path }}</code></summary>
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="error" role="alert" class="error">{{ error() }}</p>
    <UnifiedDiff v-else-if="patch !== undefined" :key="file.path" :label="file.path" :patch="patch" />
  </details>
</template>

<style scoped>
summary { cursor: pointer; }
details[open] summary { margin-block-end: .5rem; }
svg { margin-inline: .2rem; vertical-align: -.15em; }
.added { color: var(--success); }
.removed { color: var(--danger); }
.modified { color: var(--warning); }
</style>
