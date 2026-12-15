<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { CommitVersions, RepositoryFile } from '@albaz/schema'
import { ApiError } from '../api'
import { useCommitFlow, versionChoices } from '../commit'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from '../components/IconButton.vue'
import SaveActions from '../components/SaveActions.vue'
import UnifiedDiff from '../components/UnifiedDiff.vue'
import IgnorePreview from '../components/IgnorePreview.vue'
import CommitHistory from '../components/CommitHistory.vue'

const props = defineProps<{ path: string, fromWorkspace: boolean }>()
const { client, toast, commitOnSave } = useAdmin()
const { t, n, message, describeError } = useAdminI18n()
const file = shallowRef<RepositoryFile>()
const text = ref('')
const editorText = computed(() => text.value.replaceAll('\r\n', '\n'))
const base = ref<string | null>(null)
const error = shallowRef<UiMessage>()
const busy = ref(false)
const immersive = ref(false)
const actions = useTemplateRef('actions')
const tabs = ['fileEditor', 'fileDiff', 'preview', 'history'] as const
const tab = ref<typeof tabs[number]>('fileEditor')
const conflict = computed(() => file.value && base.value !== file.value.revision)
const dirty = computed(() => text.value !== file.value?.text || conflict.value)
const commitOnly = computed(() => ! dirty.value && !! file.value?.commitRevision)
const blocked = computed(() => ! file.value?.branch || !! file.value.blocked)
const choices = computed(() => versionChoices([{ path: props.path, staging: dirty.value && file.value?.staging
  ? { state: 'partial' } : file.value?.staging }]))
const draft = ref<string | null>(null)
const savingDraft = ref(false)
const draftError = shallowRef<UiMessage>()
let timer: ReturnType<typeof setTimeout> | undefined
let writes = Promise.resolve()
const flush = (force = false) => {
  if (! timer && ! force) return writes
  savingDraft.value = true
  clearTimeout(timer)
  timer = undefined
  const value = dirty.value ? { text: text.value, base: base.value } : null
  writes = writes.then(async () => {
    try {
      if (value || draft.value) draft.value = (await client.writeFileDraft(props.path, { expected: draft.value, value }))?.revision ?? null
      draftError.value = undefined
    }
    catch (cause) {
      draftError.value = message(cause instanceof ApiError && cause.code === 'draft_conflict' ? 'sharedDraftConflict' : 'fileDraftFailure')
    }
  })
  const pending = writes
  void pending.then(() => { if (writes === pending && ! timer) savingDraft.value = false })
  return writes
}
const persist = () => {
  clearTimeout(timer)
  savingDraft.value = true
  timer = setTimeout(flush, 300)
}
const edit = (value: string) => {
  text.value = text.value.includes('\r\n') || file.value?.text.includes('\r\n') ? value.replaceAll('\n', '\r\n') : value
  persist()
}
const keep = () => {
  base.value = file.value!.revision
  persist()
  tab.value = 'fileEditor'
}
const restore = (value: string) => {
  text.value = value
  keep()
  toast.value = message('historicalDraftReady')
}
const load = async (discard = false) => {
  if (discard && file.value && dirty.value && ! window.confirm(t('fileDraftClear'))) return
  busy.value = true
  error.value = undefined
  try {
    await flush()
    if (discard && draft.value && ! draftError.value) {
      await client.writeFileDraft(props.path, { expected: draft.value, value: null })
      draft.value = null
    }
    const [saved, record] = await Promise.all([client.repositoryFile(props.path), client.fileDraft(props.path)])
    file.value = saved
    draft.value = record?.revision ?? null
    draftError.value = undefined
    text.value = record?.value.text ?? saved.text
    base.value = record ? record.value.base : saved.revision
    tab.value = conflict.value ? 'fileDiff' : 'fileEditor'
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}
const { run, committing } = useCommitFlow(busy, error, () => load())
const save = async (commit: boolean, summary?: string, versions?: CommitVersions) => {
  if (busy.value || ! file.value || conflict.value) return
  const reviewed = file.value.staging?.revision
  if (dirty.value) {
    busy.value = true
    error.value = undefined
    try {
      // Revalidate our draft revision even if autosave has already finished.
      await flush(true)
      if (draftError.value) return
      file.value = await client.saveRepositoryFile(props.path, { expected: base.value, text: text.value })
      base.value = file.value.revision
      await flush(true)
      toast.value = message('saved')
    }
    catch (cause) {
      if (cause instanceof ApiError && cause.code === 'git_file_changed') {
        tab.value = 'fileDiff'
        try { file.value = await client.repositoryFile(props.path) }
        catch (failure) { error.value = describeError(failure) }
      }
      else error.value = describeError(cause)
      return
    }
    finally { busy.value = false }
  }
  if (commit && file.value.commitRevision && ! blocked.value) {
    if (reviewed !== file.value.staging?.revision || (choices.value.length && ! versions)) {
      error.value = message('pendingChanged')
      return
    }
    await run({ type: 'repository', path: props.path }, file.value.commitRevision, summary, choices.value.length ? versions : undefined)
  }
}
const leave = async () => {
  if (busy.value) return false
  await flush()
  return ! draftError.value || window.confirm(t('confirmDiscard'))
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
const unload = (event: BeforeUnloadEvent) => {
  if (savingDraft.value || draftError.value) event.preventDefault()
}
const keydown = (event: KeyboardEvent) => {
  if (event.defaultPrevented || actions.value?.confirming) return
  if (event.key === 'Escape') immersive.value = false
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (dirty.value && tab.value !== 'history') void save(false)
  }
}
onMounted(() => {
  window.addEventListener('beforeunload', unload)
  window.addEventListener('keydown', keydown)
  void load()
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('beforeunload', unload)
  window.removeEventListener('keydown', keydown)
})
</script>

<template>
  <section class="file-editor fields" :class="{ immersive }">
    <RouterLink v-if="! immersive" :to="fromWorkspace ? { name: 'versions' } : { name: 'settings', query: { view: 'git' } }">
      ← {{ t(fromWorkspace ? 'workspace' : 'settingsGit') }}
    </RouterLink>
    <div class="page-heading">
      <h1><span v-if="file && dirty" class="unsaved-dot" :title="t('unsaved')"></span>{{ path }}</h1>
      <div v-if="tab !== 'history' || immersive" class="actions">
        <IconButton v-if="tab !== 'history'" icon="sync" :label="t('reload')" :disabled="busy" @click="load(true)" />
        <IconButton :icon="immersive ? 'collapse' : 'expand'" :label="t(immersive ? 'exitImmersive' : 'enterImmersive')" @click="immersive = ! immersive" />
        <SaveActions v-if="tab !== 'history'" ref="actions" :busy="busy" :committing="committing" :commit-only="commitOnly"
          :disabled="busy || !! conflict || (! dirty && ! commitOnly) || ! file"
          :choices="choices" :commit-disabled="blocked && (commitOnly || commitOnSave)" @save="save"
          @commit="(summary, versions) => save(true, summary, versions)" />
      </div>
    </div>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <template v-if="file">
      <div class="section-tabs">
        <button v-for="item in tabs" :key="item" class="section-tab" :aria-current="item === tab ? 'page' : undefined" @click="tab = item">{{ t(item) }}</button>
      </div>
      <div v-if="conflict" class="actions">
        <span class="error" role="alert">{{ t('fileChanged') }}</span>
        <button :disabled="busy" @click="keep">{{ t('useLatestFile') }}</button>
        <button :disabled="busy" @click="load(true)">{{ t('discardAndReload') }}</button>
      </div>
      <p v-if="blocked" class="muted">{{ t('fileCommitBlocked') }}</p>
      <p v-else-if="choices.length" class="muted">{{ t('reviewPartial') }}</p>
      <p v-if="draftError" role="alert" class="error">{{ draftError() }} <button @click="persist">{{ t('retry') }}</button></p>
      <template v-if="tab === 'fileEditor'">
        <textarea :value="editorText" :aria-label="path" :readonly="busy" spellcheck="false" @input="edit(($event.target as HTMLTextAreaElement).value)" />
        <div class="actions muted">
          <small>{{ t('editorHint', { count: n(text.length) }, text.length) }}</small>
          <small v-if="! draftError && (savingDraft || draft)">{{ t(savingDraft ? 'localDraftSaving' : 'localDraftSaved') }}</small>
        </div>
      </template>
      <IgnorePreview v-else-if="tab === 'preview'" :key="file.revision ?? ''" :path="path" :text="text" />
      <CommitHistory v-else-if="tab === 'history'" :file="file" :draft-dirty="dirty" :restore-disabled="busy || !! draftError" @restore-file="restore" />
      <UnifiedDiff v-else-if="text !== file.text" :label="t('fileDiff')" :before="file.text" :after="text" />
      <p v-else class="muted">{{ t('noVersionDifferences') }}</p>
    </template>
  </section>
</template>

<style scoped>
.file-editor.immersive { position: fixed; inset: 0; z-index: 10; overflow: auto; padding: 1rem; background: var(--surface); }
.file-editor .page-heading { margin: 0; }
h1 { overflow-wrap: anywhere; }
textarea { font-family: monospace; line-height: 1.55; height: 55dvh; min-height: 10rem; tab-size: 4; }
.immersive textarea { flex: 1; resize: none; }
</style>
