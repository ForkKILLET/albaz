<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { RepositoryFiles } from '@albaz/schema'
import AppSelect from './AppSelect.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'

const { notice, client, capabilities } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const files = shallowRef<RepositoryFiles>()
const location = (path: string) => ({ name: 'file', params: { path: path.split('/') } })
const existing = computed(() => [...new Set([...(files.value?.paths ?? []), ...(files.value?.drafts ?? [])])].sort())
const target = ref('')
const options = computed(() => (files.value?.directories ?? []).flatMap(dir => {
  const path = dir ? dir + '/.gitignore' : '.gitignore'
  return existing.value.includes(path) ? [] : [{ value: path, label: dir || '/' }]
}))
const autoCommit = ref(false)
const dirty = computed((): boolean => !! settings.value && autoCommit.value !== (settings.value.config.git?.autoCommit ?? false))
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, ({ config }) => {
  autoCommit.value = config.git?.autoCommit ?? false
}, !! capabilities.value?.projectSettings)
onMounted(async () => {
  if (! capabilities.value?.git) return
  try {
    files.value = await client.repositoryFiles()
    target.value = options.value[0]?.value ?? ''
  }
  catch (cause) { error.value = describeError(cause) }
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
      <label class="checkbox-label"><input v-model="autoCommit" type="checkbox" :disabled="busy || ! settings.writable" /><span>{{ t('projectAutoCommit') }}</span></label>
      <div v-if="settings.writable" class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
      </div>
    </form>
    <section v-if="files" class="fields">
      <h2>{{ t('ignoreRules') }}</h2>
      <div v-if="existing.length" class="diff-stack">
        <RouterLink v-for="path in existing" :key="path" :to="location(path)">
          <span v-if="files.drafts.includes(path)" class="unsaved-dot" :title="t('draftBadge')"></span><code>{{ path }}</code>
        </RouterLink>
      </div>
      <div v-if="target" class="new-rule">
        <AppSelect v-model="target" :label="t('ruleDirectory')" :options="options" />
        <RouterLink :to="location(target)" class="button">{{ t('newIgnoreFile') }}</RouterLink>
      </div>
    </section>
  </section>
</template>

<style scoped>
.new-rule { display: flex; align-items: end; flex-wrap: wrap; gap: .5rem; }
.new-rule .select-field { flex: 1 1 12rem; }
code { overflow-wrap: anywhere; }
</style>
