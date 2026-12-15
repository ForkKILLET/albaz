<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import type { RepositoryFile } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{ file: RepositoryFile, hash: string, dirty?: boolean, disabled?: boolean }>()
const emit = defineEmits<{ restore: [text: string] }>()
const { client } = useAdmin()
const { t, describeError } = useAdminI18n()
const version = shallowRef<Awaited<ReturnType<typeof client.fileVersion>>>()
const error = shallowRef<UiMessage>()
const compare = ref(false)
const confirming = ref(false)
onMounted(async () => {
  try { version.value = await client.fileVersion(props.file.path, props.hash) }
  catch (cause) { error.value = describeError(cause) }
})
const restore = () => {
  confirming.value = false
  if (! props.disabled && version.value && version.value.text !== null) emit('restore', version.value.text)
}
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error() }}</p>
  <p v-else-if="! version" role="status">{{ t('loading') }}</p>
  <div v-else class="fields file-version">
    <div class="actions">
      <div class="button-group view-switch">
        <button :aria-pressed="! compare" @click="compare = false">{{ t('viewCommitChanges') }}</button>
        <button :aria-pressed="compare" @click="compare = true">{{ t('compareWithSaved') }}</button>
      </div>
      <button v-if="version.text !== null" :disabled="disabled || (file.revision !== null && version.text === file.text)"
        @click="confirming = true">{{ t('restoreAsDraft') }}</button>
      <span v-else class="muted">{{ t('fileMissingVersion') }}</span>
    </div>
    <UnifiedDiff v-if="! compare" :label="file.path" :patch="version.patch" />
    <UnifiedDiff v-else-if="file.text !== version.text" :label="t('compareWithSaved')" :before="file.text" :after="version.text ?? ''" />
    <p v-else class="muted">{{ t('noVersionDifferences') }}</p>
    <CommitDialog v-if="confirming" :title="t('restoreAsDraft')" :custom="false" @cancel="confirming = false" @confirm="restore">
      <p>{{ t('fileRestoreHelp') }}</p>
      <p v-if="dirty">{{ t('restoreReplacesDraft') }}</p>
    </CommitDialog>
  </div>
</template>

<style scoped>
.file-version { margin-top: .75rem; }
</style>
