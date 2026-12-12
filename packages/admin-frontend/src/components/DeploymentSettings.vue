<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { AdminDeploymentSettings, AdminUpdateDeployment } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import { ApiError } from '../api'

const { client, refresh, capabilities, notice } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const settings = shallowRef<AdminDeploymentSettings>()
const busy = ref(true)
const error = shallowRef<UiMessage>()
const stale = ref(false)
const site = ref('')
const git = ref(false)
const remote = ref('')
const branch = ref('')
const siteInvalid = computed(() => site.value.trim() !== '' && ! /^https?:\/\//i.test(site.value.trim()))
const configured = computed(() => settings.value?.deployment)
const publication = computed(() => configured.value && 'using' in configured.value ? configured.value : undefined)
const dirty = computed(() => !! settings.value?.writable && (
  site.value.trim() !== (configured.value?.site ?? '') || git.value !== !! publication.value ||
  git.value && (remote.value.trim() !== (publication.value?.remote ?? '') || branch.value.trim() !== (publication.value?.branch ?? ''))
))
const leave = () => (! settings.value || ! busy.value) && (! dirty.value || window.confirm(t('confirmDiscard')))
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)

const reset = () => {
  site.value = configured.value?.site ?? ''
  git.value = !! publication.value
  remote.value = publication.value?.remote ?? ''
  branch.value = publication.value?.branch ?? ''
  stale.value = false
  error.value = undefined
}
const load = async () => {
  busy.value = true
  error.value = undefined
  try {
    settings.value = await client.deploymentSettings()
    reset()
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}
const save = async () => {
  if (! settings.value?.writable || busy.value || stale.value || siteInvalid.value || ! dirty.value) return
  const url = site.value.trim() || undefined
  const deployment: AdminUpdateDeployment['deployment'] = git.value
    ? { using: 'git', site: url, remote: remote.value.trim() || undefined, branch: branch.value.trim() || undefined }
    : url ? { site: url } : null
  busy.value = true
  error.value = undefined
  try {
    settings.value = await client.updateDeploymentSettings({ expectedRevision: settings.value.revision, deployment })
    reset()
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
  <section class="fields deployment-settings" :aria-label="t('settingsDeployment')">
    <p v-if="settings" class="muted">{{ t('deploymentSettingsFile') }}: <code>{{ settings.file }}</code></p>
    <p v-else-if="busy" role="status">{{ t('loading') }}</p>
    <p v-if="settings?.target" class="muted">{{ t('publicationTarget') }}: <code>{{ settings.target }}</code></p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('deploymentSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <div v-if="error && ! settings" class="actions">
      <button type="button" :disabled="busy" @click="load">{{ t('reload') }}</button>
    </div>
    <form v-if="settings" class="fields" @submit.prevent="save">
      <label>{{ t('deploymentSite') }}
        <input v-model="site" type="url" :disabled="busy || ! settings.writable" :aria-invalid="siteInvalid || undefined" placeholder="https://example.com/" />
        <span v-if="siteInvalid" class="error">{{ t('deploymentSiteInvalid') }}</span>
        <span v-else class="muted">{{ t('deploymentSiteHelp') }}</span>
      </label>
      <label class="actions git-toggle"><input v-model="git" type="checkbox" :disabled="busy || ! settings.writable || ! capabilities?.git && ! git" /> {{ t('deploymentEnableGit') }}</label>
      <div v-if="git" class="target-fields">
        <label>{{ t('deploymentRemote') }} <input v-model="remote" spellcheck="false" :disabled="busy || ! settings.writable" /></label>
        <label>{{ t('deploymentBranch') }} <input v-model="branch" spellcheck="false" :disabled="busy || ! settings.writable" /></label>
      </div>
      <p v-if="git" class="muted">{{ t('deploymentUpstreamHelp') }}</p>
      <template v-if="settings.writable">
        <div class="actions">
          <button type="submit" class="primary" :disabled="busy || stale || siteInvalid || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
          <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
          <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
        </div>
        <p class="muted">{{ t('deploymentSettingsHelp') }}</p>
      </template>
    </form>
  </section>
</template>

<style scoped>
.deployment-settings { overflow-wrap: anywhere; }
.git-toggle { flex-direction: row; }
.target-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .75rem; }
</style>
