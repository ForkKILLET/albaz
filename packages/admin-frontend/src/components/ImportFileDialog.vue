<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import FilePicker from './FilePicker.vue'

const emit = defineEmits<{ close: [] }>()
const { client, drafts, capabilities } = useAdmin()
const { t, locale, describeError } = useAdminI18n()
const router = useRouter()
const dialog = useTemplateRef('dialog')
const title = useId()
const ignoreHint = useId()
const includeIgnored = ref(false)
const files = ref<Awaited<ReturnType<typeof client.importableFiles>>>()
const error = ref<UiMessage>()
const paths = computed(() => files.value?.map(file => file.path) ?? [])
const ignored = computed(() => new Set(files.value?.filter(file => file.gitIgnored).map(file => file.path)))
const select = (path: string) => router.push({ name: 'import', query: { path } })
watch(includeIgnored, async (include, _, onCleanup) => {
  const request = new AbortController()
  onCleanup(() => request.abort())
  error.value = undefined
  files.value = undefined
  try {
    const result = await client.importableFiles(include, request.signal)
    if (! request.signal.aborted) files.value = result
  }
  catch (cause) { if (! request.signal.aborted) error.value = describeError(cause) }
}, { immediate: true })
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="import-dialog" :aria-labelledby="title" @cancel.prevent="emit('close')">
      <div class="fields">
        <h2 :id="title">{{ t('importFile') }}</h2>
        <FilePicker :paths="paths" :locale="locale" :label="t('importFileTree')" :search-label="t('searchFiles')"
          :search-scope-label="t('searchEntireDataDirectory')" :location-label="t('importDirectoryLocation')"
          :root-label="t('importDataDirectory')" :expand-label="name => t('expandImportDirectory', { name })"
          :collapse-label="name => t('collapseImportDirectory', { name })" @select="select">
          <template #options>
            <div v-if="capabilities?.git" class="ignore-options">
              <label class="checkbox-label">
                <input v-model="includeIgnored" type="checkbox" :aria-describedby="includeIgnored ? ignoreHint : undefined" />
                <span>{{ t('showGitIgnoredFiles') }}</span>
              </label>
              <p v-if="includeIgnored" :id="ignoreHint" class="muted">{{ t('gitIgnoredImportHint') }}</p>
            </div>
          </template>
          <template #file-suffix="{ path }">
            <span v-if="drafts.has(undefined, path)" class="unsaved-dot" :title="t('draftBadge')" role="img" :aria-label="t('draftBadge')"></span>
            <span v-if="ignored.has(path)" class="muted badge">{{ t('gitIgnoredFile') }}</span>
          </template>
          <template #empty="{ searching }">
            <p v-if="error" class="error" role="alert">{{ error() }}</p>
            <p v-else-if="! files" role="status">{{ t('loadingImportFiles') }}</p>
            <p v-else class="muted" role="status">{{ t(searching && files.length ? 'noMatchingImportFiles' : 'noImportFiles') }}</p>
          </template>
          <template #actions="{ selection, confirm }">
            <div class="actions dialog-actions">
              <button v-if="selection" type="button" class="primary" @click="confirm">
                {{ t(selection === 'directory' ? 'openImportDirectory' : 'selectImportFile') }}
              </button>
              <button type="button" @click="emit('close')">{{ t('cancel') }}</button>
            </div>
          </template>
        </FilePicker>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.import-dialog { width: min(36rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 1px solid var(--border); border-radius: .4rem; color: var(--color-fg); background: var(--surface); }
.import-dialog::backdrop { background: rgb(0 0 0 / .65); }
.ignore-options, .badge { font-size: .875rem; }
.dialog-actions { justify-content: end; }
</style>
