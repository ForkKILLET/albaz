<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ContentDependency, ManifestRelativePath } from '@albaz/schema'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdmin } from '../context'
import { dependencyIssueLabels } from '../dependency-status'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from './IconButton.vue'
import PendingAsset from './PendingAsset.vue'

const props = defineProps<{
  path: string, mediaType: ManifestMediaType, text: string, active: boolean, disabled?: boolean, postId?: string,
  savedPaths?: readonly string[], savedRevision?: string, pendingAssets: ReadonlyMap<string, { shared: boolean }>,
  committing: string, commitDisabled: boolean,
}>()
const emit = defineEmits<{ commit: [path: string] }>()
const model = defineModel<ContentDependency[]>()
const packages = defineModel<string[]>('packages')
const { client, capabilities } = useAdmin()
const { t, describeError } = useAdminI18n()
const input = ref('')
const busy = ref(false)
const scanned = ref(false)
const error = ref<UiMessage>()
const deployment = ref<Awaited<ReturnType<typeof client.dependencyDeployment>>>()
const checkingDeployment = ref(false)
const deploymentError = ref<UiMessage>()
const hint = useId()
let pending: AbortController | undefined
const candidates = computed(() => model.value ?? [])
const savedPaths = computed(() => JSON.stringify(props.savedPaths ?? []))
const canCheck = computed(() => !! props.postId && !! capabilities.value?.deployment && !! props.savedPaths?.length)
const deploymentRows = computed(() => {
  const issues = new Map(deployment.value?.issues.map(issue => [issue.path, issue.state]))
  const paths = new Set(deployment.value?.paths)
  const saved = new Set(props.savedPaths)
  return candidates.value.map(entry => ({ ...entry, state: paths.has(entry.path) ? issues.get(entry.path) ?? 'matches' as const
    : deployment.value && ! saved.has(entry.path) ? 'unsaved' as const : undefined }))
})
const onlineIssues = computed(() => deploymentRows.value.filter(({ state }) => state === 'missing' || state === 'changed').length)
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

const checkDeployment = async (refresh = false) => {
  if (! canCheck.value || checkingDeployment.value || props.disabled) return
  const requested = savedPaths.value
  const revision = props.savedRevision
  checkingDeployment.value = true
  deploymentError.value = undefined
  deployment.value = undefined
  try {
    const status = await client.dependencyDeployment(props.postId!, refresh)
    if (requested === savedPaths.value && revision === props.savedRevision) deployment.value = status
  }
  catch (cause) { if (requested === savedPaths.value && revision === props.savedRevision) deploymentError.value = describeError(cause) }
  finally {
    checkingDeployment.value = false
    if ((requested !== savedPaths.value || revision !== props.savedRevision) && props.active) void checkDeployment()
  }
}
watch([savedPaths, () => props.savedRevision, () => props.active, () => props.disabled], ([paths, revision, active], previous) => {
  if (paths !== previous?.[0] || revision !== previous?.[1]) {
    deployment.value = undefined
    deploymentError.value = undefined
  }
  if (active && ! deployment.value && ! deploymentError.value) void checkDeployment()
}, { immediate: true })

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
    const { paths, packages: found } = await client.scanDependencies(props.path, props.mediaType, props.text, controller.signal)
    if (controller.signal.aborted) return
    const manual = candidates.value.filter(entry => entry.source === 'manual')
    const kept = new Set(manual.map(entry => entry.path))
    setEntries([...manual, ...paths.filter(path => ! kept.has(path)).map(path => ({ path, source: 'auto' as const }))])
    if (found) packages.value = found.length ? found : undefined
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
      <div class="actions">
        <button v-if="canCheck" type="button" :disabled="disabled || checkingDeployment" @click="checkDeployment(true)">
          {{ t(checkingDeployment ? 'checkingDependencyDeployment' : 'checkDependencyDeployment') }}
        </button>
        <button v-if="mediaType !== 'text/html'" type="button" :disabled="disabled || busy || ! canScan" @click="scan">
          {{ t(busy ? 'scanningDependencies' : 'scanDependencies') }}
        </button>
      </div>
    </div>
    <div class="dependency-input">
      <input :id="hint + '-path'" v-model="input" :disabled="disabled || busy" placeholder="images/example.png" spellcheck="false"
        :aria-describedby="hint" :aria-invalid="!! file && ! valid || undefined" @keydown.enter.prevent="add" />
      <IconButton icon="plus" :label="t('addDependency')" :disabled="disabled || busy || ! valid" @click="add" />
    </div>
    <p :id="hint" class="muted">{{ t(file && ! valid ? 'invalidDependency' : 'dependencyHelp') }}</p>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-else-if="scanned" class="muted" role="status">{{ t('dependenciesScanned') }}</p>
    <p v-if="deploymentError" class="error" role="alert">{{ deploymentError() }}</p>
    <p v-else-if="onlineIssues" class="dependency-warning" role="status">{{ t('dependencyDeploymentWarning', { count: onlineIssues }, onlineIssues) }}</p>
    <ul v-if="candidates.length" class="dependency-list">
      <li v-for="entry in deploymentRows" :key="entry.path" class="dependency-row editable-dependency">
        <div class="dependency-details">
          <code>{{ entry.path }}</code>
          <template v-if="pendingAssets.has(entry.path)">
            <span v-if="pendingAssets.get(entry.path)?.shared" class="dependency-source muted">{{ t('sharedAsset') }}</span>
            <PendingAsset class="pending-dependency" :path="entry.path" :committing="committing === entry.path"
              :disabled="busy || commitDisabled" @click="emit('commit', entry.path)" />
          </template>
          <span v-if="entry.state" class="dependency-source" :class="entry.state === 'matches' ? 'clean' : entry.state === 'unsaved' ? 'muted' : 'dependency-warning'">
            {{ t(entry.state === 'matches' ? 'publicationDependencyMatches' : entry.state === 'unsaved' ? 'publicationDependencyUnsaved' : dependencyIssueLabels[entry.state]) }}
          </span>
          <button v-if="entry.source === 'auto'" type="button" class="muted dependency-source keep-dependency" :disabled="disabled || busy"
            :aria-label="t('keepDependency', { path: entry.path })" :title="t('keepDependency', { path: entry.path })" @click="markManual(entry.path)">{{ t('autoDependency') }}</button>
          <span v-else class="muted dependency-source">{{ t('manualDependency') }}</span>
        </div>
        <IconButton icon="x" class="dependency-remove" :disabled="disabled || busy" :label="t('removeDependency', { path: entry.path })"
          @click="setEntries(candidates.filter(candidate => candidate.path !== entry.path))" />
      </li>
    </ul>
    <template v-if="mediaType === 'text/typst' && packages?.length">
      <span>{{ t('typstPackages') }}</span>
      <ul class="dependency-list">
        <li v-for="spec in packages" :key="spec" class="dependency-row"><code>{{ spec }}</code></li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.dependencies { padding-top: .5rem; gap: .4rem; min-width: 0; }
.dependencies p { font-size: .85rem; overflow-wrap: anywhere; }
.dependency-heading { justify-content: space-between; }
.dependency-input { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .4rem; }
.editable-dependency { padding-block: 0; padding-inline-end: 0; }
.dependency-details { display: flex; min-width: 0; flex-wrap: wrap; align-items: center; gap: 0 .4rem; padding-block: .125rem; }
.dependency-details .dependency-source { max-inline-size: 100%; white-space: normal; overflow-wrap: anywhere; }
.keep-dependency, .dependency-remove { min-height: max(24px, 1.5rem); padding: 0; border: 0; background: transparent; }
.keep-dependency { display: grid; place-items: center; line-height: inherit; }
.keep-dependency:hover:not(:disabled) { color: var(--link); text-decoration: underline; }
.dependency-remove { flex: none; inline-size: max(24px, 1.5rem); border-radius: .3rem; color: var(--link); }
.dependency-remove:hover:not(:disabled) { background: var(--accent-soft); }
.dependencies .error { white-space: pre-wrap; }
.dependency-warning { color: var(--warning); }
.dependency-details .pending-dependency { min-height: 1.5rem; padding: 0 .25rem; font-size: inherit; }
</style>
