<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'

const { notice } = useAdmin()
const { t, message } = useAdminI18n()
const autoCommit = ref(false)
const dirty = computed((): boolean => !! settings.value && autoCommit.value !== (settings.value.config.git?.autoCommit ?? false))
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, ({ config }) => {
  autoCommit.value = config.git?.autoCommit ?? false
})
const save = async () => {
  if (await saveSettings({ git: { autoCommit: autoCommit.value } })) notice.value = message('projectSettingsSaved')
}
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsGit')">
    <p v-if="! settings && busy" role="status">{{ t('loading') }}</p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('projectSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <div v-if="error && ! settings" class="actions"><button type="button" @click="load">{{ t('reload') }}</button></div>
    <form v-if="settings" class="fields" @submit.prevent="save">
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
