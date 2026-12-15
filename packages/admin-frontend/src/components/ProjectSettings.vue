<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DataMode, ProjectDataConfig } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'
import AppSelect from './AppSelect.vue'

const { notice } = useAdmin()
const { t, message } = useAdminI18n()
const endpoint = ref('')
const localDir = ref('')
const dev = ref<DataMode>('static')
const preview = ref<DataMode>('direct')
const build = ref<NonNullable<ProjectDataConfig['build']> | 'auto'>('auto')
const cleanEndpoint = computed(() => endpoint.value.trim() || './data')
const cleanLocalDir = computed(() => localDir.value.trim() || undefined)
const missingLocalDir = computed(() => build.value === 'local' && ! cleanLocalDir.value)
const serveOptions = computed(() => [
  { value: 'static', label: t('projectStatic') },
  { value: 'direct', label: t('projectDirect') },
  { value: 'proxy', label: t('projectProxy') },
] as const)
const buildOptions = computed(() => [
  { value: 'auto', label: t(cleanLocalDir.value ? 'projectAutoLocal' : 'projectAutoRemote') },
  { value: 'local', label: t('projectBuildLocal') },
  { value: 'remote', label: t('projectBuildRemote') },
] as const)
const dirty = computed((): boolean => !! settings.value && (
  cleanEndpoint.value !== settings.value.config.data.endpoint || cleanLocalDir.value !== settings.value.config.data.localDir
  || dev.value !== (settings.value.config.data.dev ?? 'static')
  || preview.value !== (settings.value.config.data.preview ?? 'direct')
  || build.value !== (settings.value.config.data.build ?? 'auto')
))
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, ({ config }) => {
  endpoint.value = config.data.endpoint
  localDir.value = config.data.localDir ?? ''
  dev.value = config.data.dev ?? 'static'
  preview.value = config.data.preview ?? 'direct'
  build.value = config.data.build ?? 'auto'
})
const save = async () => {
  if (missingLocalDir.value || ! settings.value) return
  const previous = settings.value.config.data
  const moved = cleanLocalDir.value !== previous.localDir
  if (await saveSettings({ data: {
    endpoint: cleanEndpoint.value, localDir: cleanLocalDir.value,
    dev: dev.value === 'static' && ! previous.dev ? undefined : dev.value,
    preview: preview.value === 'direct' && ! previous.preview ? undefined : preview.value,
    build: build.value === 'auto' ? undefined : build.value,
  } })) {
    notice.value = message(moved ? 'projectSettingsRestart' : 'projectSettingsSaved')
  }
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
      <AppSelect v-model="dev" :label="t('projectDev')" :options="serveOptions" :disabled="busy || ! settings.writable" />
      <AppSelect v-model="preview" :label="t('projectPreview')" :options="serveOptions" :disabled="busy || ! settings.writable" />
      <AppSelect v-model="build" :label="t('projectBuild')" :options="buildOptions" :disabled="busy || ! settings.writable" />
      <p v-if="missingLocalDir" role="alert" class="error">{{ t('projectBuildNeedsDir') }}</p>
      <p v-else-if="(build === 'remote' || (build === 'auto' && ! cleanLocalDir)) && settings.config.typst?.render !== 'browser'" class="muted">{{ t('projectRemoteTypst') }}</p>
      <div v-if="settings.writable" class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || missingLocalDir || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
      </div>
    </form>
  </section>
</template>
