<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { DEFAULT_TYPST_PACKAGE_ENDPOINT, ManifestRelativePath, TypstPackageEndpoint, type TypstRenderMode } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'
import AppSelect from './AppSelect.vue'

const { notice } = useAdmin()
const { t, message } = useAdminI18n()
const render = ref<TypstRenderMode>('build')
const endpoint = ref('')
const invalidEndpoint = computed(() => !! endpoint.value && ! TypstPackageEndpoint.safeParse(endpoint.value).success)
const endpointHelp = useId()
const fontLines = ref('')
const fontPaths = computed(() => fontLines.value.split('\n').filter(path => path.trim()))
const invalidFont = computed(() => fontPaths.value.find(path => ! ManifestRelativePath.safeParse(path).success))
const fontsHelp = useId()
const fontsError = useId()
const options = computed((): { value: TypstRenderMode, label: string }[] => [
  { value: 'build', label: t('typstBuild') },
  { value: 'browser', label: t('typstBrowser') },
])
const dirty = computed((): boolean => !! settings.value && (
  render.value !== (settings.value.config.typst?.render ?? 'build')
  || endpoint.value !== (settings.value.config.typst?.packages?.endpoint ?? '')
  || JSON.stringify(fontPaths.value) !== JSON.stringify(settings.value.config.typst?.fonts ?? [])
))
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, ({ config }) => {
  render.value = config.typst?.render ?? 'build'
  endpoint.value = config.typst?.packages?.endpoint ?? ''
  fontLines.value = config.typst?.fonts?.join('\n') ?? ''
})
const save = async () => {
  if (invalidFont.value || invalidEndpoint.value) return
  if (await saveSettings({ typst: {
    render: render.value, fonts: fontPaths.value.length ? fontPaths.value : undefined,
    packages: endpoint.value ? { endpoint: endpoint.value } : undefined,
  } })) {
    notice.value = message('typstSettingsSaved')
  }
}
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsTypst')">
    <p v-if="! settings && busy" role="status">{{ t('loading') }}</p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('projectSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <div v-if="error && ! settings" class="actions"><button type="button" @click="load">{{ t('reload') }}</button></div>
    <form v-if="settings" class="fields" @submit.prevent="save">
      <AppSelect v-model="render" :label="t('typstRenderMode')" :options="options" :disabled="busy || ! settings.writable" />
      <label>{{ t('typstPackageEndpoint') }}
        <input v-model.trim="endpoint" :placeholder="DEFAULT_TYPST_PACKAGE_ENDPOINT" spellcheck="false" :disabled="busy || ! settings.writable"
          :aria-invalid="invalidEndpoint || undefined" :aria-describedby="endpointHelp" />
      </label>
      <p :id="endpointHelp" :class="invalidEndpoint ? 'error' : 'muted'">{{ t(invalidEndpoint ? 'typstPackageInvalid' : 'typstPackageHelp') }}</p>
      <label>{{ t('typstFonts') }}
        <textarea v-model="fontLines" rows="3" placeholder="fonts/Example.otf" spellcheck="false" :disabled="busy || ! settings.writable"
          :aria-invalid="!! invalidFont || undefined" :aria-describedby="invalidFont ? fontsHelp + ' ' + fontsError : fontsHelp"></textarea>
      </label>
      <p :id="fontsHelp" class="muted">{{ t('typstFontsHelp') }}</p>
      <p v-if="invalidFont" :id="fontsError" class="error">{{ t('typstFontInvalid', { path: invalidFont }) }}</p>
      <div v-if="settings.writable" class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || invalidEndpoint || !! invalidFont || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
      </div>
    </form>
  </section>
</template>
