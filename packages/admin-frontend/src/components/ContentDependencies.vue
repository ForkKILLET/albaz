<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ContentDependency, ManifestRelativePath } from '@albaz/schema'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from './IconButton.vue'

const props = defineProps<{ path: string, mediaType: ManifestMediaType, text: string, disabled?: boolean }>()
const model = defineModel<ContentDependency[]>()
const { client } = useAdmin()
const { t, describeError } = useAdminI18n()
const input = ref('')
const busy = ref(false)
const scanned = ref(false)
const error = ref<UiMessage>()
const hint = useId()
let pending: AbortController | undefined
const candidates = computed(() => model.value ?? [])
const file = computed(() => input.value.trim())
const valid = computed(() => ContentDependency.shape.path.safeParse(file.value).success
  && file.value !== props.path && ! candidates.value.some(entry => entry.path === file.value && entry.source === 'manual'))
const canScan = computed(() => props.mediaType !== 'text/html' && ManifestRelativePath.safeParse(props.path).success)

const cancelScan = () => {
  pending?.abort()
  pending = undefined
  busy.value = false
  scanned.value = false
  error.value = undefined
}
watch(() => [props.path, props.mediaType, props.text], cancelScan)
onBeforeUnmount(cancelScan)

const setEntries = (entries: ContentDependency[]) => { model.value = entries.length ? entries : undefined }
const add = () => {
  if (! valid.value || props.disabled || busy.value) return
  setEntries([...candidates.value.filter(entry => entry.path !== file.value), { path: file.value, source: 'manual' }])
  input.value = ''
}
const markManual = (path: string) => {
  setEntries(candidates.value.map(entry => entry.path === path ? { path, source: 'manual' } : entry))
}
const scan = async () => {
  if (! canScan.value || busy.value || props.disabled) return
  const controller = pending = new AbortController()
  busy.value = true
  error.value = undefined
  scanned.value = false
  try {
    const { paths } = await client.scanDependencies(props.path, props.mediaType, props.text, controller.signal)
    if (controller.signal.aborted) return
    const manual = candidates.value.filter(entry => entry.source === 'manual')
    const kept = new Set(manual.map(entry => entry.path))
    setEntries([...manual, ...paths.filter(path => ! kept.has(path)).map(path => ({ path, source: 'auto' as const }))])
    scanned.value = true
  }
  catch (cause) { if (! controller.signal.aborted) error.value = describeError(cause) }
  finally {
    if (pending === controller) {
      pending = undefined
      busy.value = false
    }
  }
}
</script>

<template>
  <div class="fields dependencies">
    <div class="actions dependency-heading">
      <label :for="hint + '-path'">{{ t('contentDependencies') }}</label>
      <button v-if="mediaType !== 'text/html'" type="button" :disabled="disabled || busy || ! canScan" @click="scan">
        {{ t(busy ? 'scanningDependencies' : 'scanDependencies') }}
      </button>
    </div>
    <div class="dependency-input">
      <input :id="hint + '-path'" v-model="input" :disabled="disabled || busy" placeholder="images/example.png" spellcheck="false"
        :aria-describedby="hint" :aria-invalid="!! file && ! valid || undefined" @keydown.enter.prevent="add" />
      <IconButton icon="plus" :label="t('addDependency')" :disabled="disabled || busy || ! valid" @click="add" />
    </div>
    <p :id="hint" class="muted">{{ t(file && ! valid ? 'invalidDependency' : 'dependencyHelp') }}</p>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-else-if="scanned" class="muted" role="status">{{ t('dependenciesScanned') }}</p>
    <ul v-if="candidates.length" class="dependency-list">
      <li v-for="entry in candidates" :key="entry.path" class="dependency-row editable-dependency">
        <code>{{ entry.path }}</code>
        <div class="dependency-actions">
          <button v-if="entry.source === 'auto'" type="button" class="muted dependency-source keep-dependency" :disabled="disabled || busy"
            :aria-label="t('keepDependency', { path: entry.path })" :title="t('keepDependency', { path: entry.path })" @click="markManual(entry.path)">{{ t('autoDependency') }}</button>
          <span v-else class="muted dependency-source">{{ t('manualDependency') }}</span>
          <IconButton icon="x" class="dependency-remove" :disabled="disabled || busy" :label="t('removeDependency', { path: entry.path })"
            @click="setEntries(candidates.filter(candidate => candidate.path !== entry.path))">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
          </IconButton>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.dependencies { padding-top: .5rem; gap: .4rem; min-width: 0; }
.dependencies p { font-size: .85rem; overflow-wrap: anywhere; }
.dependency-heading { justify-content: space-between; }
.dependency-input { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .4rem; }
.editable-dependency { padding-block: 0; padding-inline-end: 0; }
.dependency-actions { display: inline-flex; flex: none; align-items: center; gap: .25rem; }
.keep-dependency, .dependency-remove { min-height: max(24px, 1.5rem); padding: 0; border: 0; background: transparent; }
.keep-dependency:hover:not(:disabled) { color: var(--link); text-decoration: underline; }
.dependency-remove { inline-size: max(24px, 1.5rem); border-radius: .3rem; color: var(--link); }
.dependency-remove:hover:not(:disabled) { background: var(--accent-soft); }
.dependencies .error { white-space: pre-wrap; }
</style>
