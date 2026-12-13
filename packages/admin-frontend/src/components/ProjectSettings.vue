<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'

const { notice } = useAdmin()
const { t, message } = useAdminI18n()
const endpoint = ref('')
const localDir = ref('')
const autoCommit = ref(false)
const cleanEndpoint = computed(() => endpoint.value.trim() || './data')
const cleanLocalDir = computed(() => localDir.value.trim() || undefined)
const dataChanged = computed((): boolean => !! settings.value && (
  cleanEndpoint.value !== settings.value.config.data.endpoint || cleanLocalDir.value !== settings.value.config.data.localDir
))
const gitChanged = computed((): boolean => !! settings.value && autoCommit.value !== (settings.value.config.git?.autoCommit ?? false))
const dirty = computed(() => dataChanged.value || gitChanged.value)
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, ({ config }) => {
  endpoint.value = config.data.endpoint
  localDir.value = config.data.localDir ?? ''
  autoCommit.value = config.git?.autoCommit ?? false
})
const save = async () => {
  const moved = cleanLocalDir.value !== settings.value?.config.data.localDir
  if (await saveSettings({
    ...(dataChanged.value ? { data: { endpoint: cleanEndpoint.value, localDir: cleanLocalDir.value } } : {}),
    ...(gitChanged.value ? { git: { autoCommit: autoCommit.value } } : {}),
  })) notice.value = message(moved ? 'projectSettingsRestart' : 'projectSettingsSaved')
}
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsProject')">
    <p v-if="! settings && busy" role="status">{{ t('loading') }}</p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('projectSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <div v-if="error && ! settings" class="actions"><button type="button" @click="load">{{ t('reload') }}</button></div>
    <form v-if="settings" class="fields" @submit.prevent="save">
      <label>{{ t('projectDataEndpoint') }}
        <input v-model="endpoint" placeholder="./data" spellcheck="false" :disabled="busy || ! settings.writable" />
      </label>
      <label>{{ t('projectLocalDir') }}
        <input v-model="localDir" spellcheck="false" :disabled="busy || ! settings.writable" />
      </label>
      <label class="actions auto-commit"><input v-model="autoCommit" type="checkbox" :disabled="busy || ! settings.writable" />{{ t('projectAutoCommit') }}</label>
      <div v-if="settings.writable" class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.auto-commit { flex-direction: row; }
</style>
