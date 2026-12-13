<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ContentDependency, ManifestRelativePath } from '@albaz/schema'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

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
    <label>{{ t('contentDependencies') }}
      <input v-model="input" :disabled="disabled || busy" placeholder="images/example.png" spellcheck="false"
        :aria-describedby="hint" :aria-invalid="!! file && ! valid || undefined" @keydown.enter.prevent="add" />
    </label>
    <p :id="hint" class="muted">{{ t(file && ! valid ? 'invalidDependency' : 'dependencyHelp') }}</p>
    <div class="actions">
      <button type="button" :disabled="disabled || busy || ! valid" @click="add">{{ t('addDependency') }}</button>
      <button v-if="mediaType !== 'text/html'" type="button" :disabled="disabled || busy || ! canScan" @click="scan">
        {{ t(busy ? 'scanningDependencies' : 'scanDependencies') }}
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-else-if="scanned" class="muted" role="status">{{ t('dependenciesScanned') }}</p>
    <ul v-if="candidates.length" class="fields dependency-list">
      <li v-for="entry in candidates" :key="entry.path" class="actions">
        <code>{{ entry.path }}</code>
        <span class="muted">{{ t(entry.source === 'auto' ? 'autoDependency' : 'manualDependency') }}</span>
        <button type="button" :disabled="disabled || busy" :aria-label="t('removeDependency', { path: entry.path })"
          @click="setEntries(candidates.filter(candidate => candidate.path !== entry.path))">{{ t('removeDependencyShort') }}</button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.dependencies { border-top: 1px solid var(--border); padding-top: .75rem; gap: .4rem; min-width: 0; }
.dependencies p, .dependency-list { font-size: .85rem; overflow-wrap: anywhere; }
.dependency-list { list-style: none; padding: 0; }
.dependencies .error { white-space: pre-wrap; }
</style>
