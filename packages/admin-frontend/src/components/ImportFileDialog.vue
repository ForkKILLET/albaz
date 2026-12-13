<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef } from 'vue'
import type { ImportableFile } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

const emit = defineEmits<{ close: [] }>()
const { client, drafts } = useAdmin()
const { t, locale, describeError } = useAdminI18n()
const dialog = useTemplateRef('dialog')
const title = useId()
const query = ref('')
const files = ref<ImportableFile[]>()
const error = ref<UiMessage>()
const matches = computed(() => {
  const term = query.value.trim().toLocaleLowerCase(locale.value)
  return files.value?.filter(file => file.path.toLocaleLowerCase(locale.value).includes(term)) ?? []
})

onMounted(async () => {
  dialog.value?.showModal()
  try { files.value = await client.importableFiles() }
  catch (cause) { error.value = describeError(cause) }
})
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="import-dialog" :aria-labelledby="title" @cancel.prevent="emit('close')">
      <div class="fields">
        <h2 :id="title">{{ t('importFile') }}</h2>
        <label>{{ t('searchFiles') }}
          <input v-model="query" type="search" autofocus />
        </label>
        <p v-if="error" class="error" role="alert">{{ error() }}</p>
        <p v-else-if="! files" role="status">{{ t('loadingImportFiles') }}</p>
        <p v-else-if="! matches.length" class="muted" role="status">{{ t(files.length ? 'noMatchingImportFiles' : 'noImportFiles') }}</p>
        <ul v-else class="import-files">
          <li v-for="file in matches" :key="file.path">
            <RouterLink :to="{ name: 'import', query: { path: file.path } }">
              <span v-if="drafts.has(undefined, file.path)" class="unsaved-dot" :title="t('draftBadge')" role="img" :aria-label="t('draftBadge')"></span>
              <code>{{ file.path }}</code>
            </RouterLink>
          </li>
        </ul>
        <div class="actions dialog-actions"><button type="button" @click="emit('close')">{{ t('cancel') }}</button></div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.import-dialog { width: min(36rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 1px solid var(--border); border-radius: .4rem; color: var(--color-fg); background: var(--surface); }
.import-dialog::backdrop { background: rgb(0 0 0 / .65); }
.import-files { list-style: none; padding: .15rem; max-height: min(45dvh, 20rem); overflow: auto; }
.import-files a { display: flex; align-items: center; gap: .45rem; min-height: var(--control-height); padding: .35rem .5rem; border-radius: .25rem; overflow-wrap: anywhere; }
.import-files a:is(:hover, :focus-visible) { background: var(--accent-soft); }
.dialog-actions { justify-content: end; }
</style>
