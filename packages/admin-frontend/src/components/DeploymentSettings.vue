<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { AdminDeploymentSettings, AdminUpdateDeployment } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import { ApiError } from '../api'

const emit = defineEmits<{ saved: [] }>()
const { client, refresh, capabilities, notice } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const settings = shallowRef<AdminDeploymentSettings>()
const editing = ref(false)
const busy = ref(false)
const error = shallowRef<UiMessage>()
const stale = ref(false)
const site = ref('')
const git = ref(false)
const remote = ref('')
const branch = ref('')
const siteInvalid = computed(() => site.value.trim() !== '' && ! /^https?:\/\//i.test(site.value.trim()))
const begin = () => {
  const current = settings.value?.deployment
  const publishing = current && 'using' in current ? current : undefined
  site.value = current?.site ?? ''
  git.value = !! publishing
  remote.value = publishing?.remote ?? ''
  branch.value = publishing?.branch ?? ''
  editing.value = true
}
const load = async () => {
  busy.value = true
  error.value = undefined
  stale.value = false
  try {
    settings.value = await client.deploymentSettings()
    if (editing.value || (! capabilities.value?.publish && settings.value.writable)) begin()
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}
const save = async () => {
  if (! settings.value?.writable || busy.value || stale.value || siteInvalid.value) return
  const url = site.value.trim() || undefined
  const deployment: AdminUpdateDeployment['deployment'] = git.value
    ? { using: 'git', site: url, remote: remote.value.trim() || undefined, branch: branch.value.trim() || undefined }
    : url ? { site: url } : null
  busy.value = true
  error.value = undefined
  try {
    settings.value = await client.updateDeploymentSettings({ expectedRevision: settings.value.revision, deployment })
    editing.value = false
    emit('saved')
    await refresh()
    notice.value = message('deploymentSettingsSaved')
  }
  catch (cause) {
    stale.value = cause instanceof ApiError && cause.code === 'deployment_config_changed'
    error.value = stale.value ? message('deploymentSettingsConflict') : describeError(cause)
  }
  finally { busy.value = false }
}
onMounted(load)
</script>

<template>
  <section class="fields deployment-settings" :aria-label="t('deploymentSettings')">
    <div class="actions settings-heading">
      <div>
        <h2>{{ t('deploymentSettings') }}</h2>
        <p v-if="settings" class="muted">{{ t('deploymentSettingsFile') }}: <code>{{ settings.file }}</code></p>
      </div>
      <button v-if="settings?.writable && ! editing" type="button" :disabled="busy" @click="begin">{{ t('deploymentSettingsEdit') }}</button>
    </div>
    <p v-if="settings?.target" class="muted">{{ t('publicationTarget') }}: <code>{{ settings.target }}</code></p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('deploymentSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <button v-if="stale || error && ! settings" type="button" :disabled="busy" @click="load">{{ t('reload') }}</button>
    <form v-if="settings?.writable && editing" class="fields" @submit.prevent="save">
      <label>{{ t('deploymentSite') }}
        <input v-model="site" type="url" :disabled="busy" :aria-invalid="siteInvalid || undefined" placeholder="https://example.com/" />
        <span v-if="siteInvalid" class="error">{{ t('deploymentSiteInvalid') }}</span>
        <span v-else class="muted">{{ t('deploymentSiteHelp') }}</span>
      </label>
      <label class="actions git-toggle"><input v-model="git" type="checkbox" :disabled="busy || ! capabilities?.git && ! git" /> {{ t('deploymentEnableGit') }}</label>
      <div v-if="git" class="target-fields">
        <label>{{ t('deploymentRemote') }} <input v-model="remote" spellcheck="false" :disabled="busy" /></label>
        <label>{{ t('deploymentBranch') }} <input v-model="branch" spellcheck="false" :disabled="busy" /></label>
      </div>
      <p v-if="git" class="muted">{{ t('deploymentUpstreamHelp') }}</p>
      <div class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || siteInvalid">{{ t(busy ? 'saving' : 'deploymentSettingsSave') }}</button>
        <button type="button" :disabled="busy" @click="editing = false">{{ t('cancel') }}</button>
      </div>
      <p class="muted">{{ t('deploymentSettingsHelp') }}</p>
    </form>
  </section>
</template>

<style scoped>
.deployment-settings { min-width: 0; margin-bottom: 1rem; padding: 1rem; border: 1px solid var(--border); border-radius: .3rem; overflow-wrap: anywhere; }
.settings-heading { justify-content: space-between; }
.git-toggle { flex-direction: row; }
.target-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .75rem; }
</style>
