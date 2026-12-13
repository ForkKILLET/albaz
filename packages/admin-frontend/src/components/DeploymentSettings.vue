<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { AdminProjectSettings, DeploymentSettings } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { useProjectSettings } from '../project-settings'
import AppSelect from './AppSelect.vue'

const { capabilities, notice } = useAdmin()
const { t, message } = useAdminI18n()
const site = ref('')
type PublicationMethod = 'manual' | 'git'
const method = ref<PublicationMethod>('manual')
const git = computed(() => method.value === 'git')
const remote = ref('')
const branch = ref('')
const siteStatusId = useId()
const targetStatusId = useId()
const siteInvalid = computed(() => site.value.trim() !== '' && ! /^https?:\/\//i.test(site.value.trim()))
const readConfig = (): AdminProjectSettings | undefined => settings.value
const configured = computed(() => readConfig()?.config.deployment)
const publication = computed(() => configured.value && 'using' in configured.value ? configured.value : undefined)
const dirty = computed(() => (
  site.value.trim() !== (configured.value?.site ?? '') || git.value !== !! publication.value ||
  git.value && (remote.value.trim() !== (publication.value?.remote ?? '') || branch.value.trim() !== (publication.value?.branch ?? ''))
))
const { settings, busy, stale, error, load, reset, save: saveSettings } = useProjectSettings(dirty, () => {
  site.value = configured.value?.site ?? ''
  method.value = publication.value?.using ?? 'manual'
  remote.value = publication.value?.remote ?? ''
  branch.value = publication.value?.branch ?? ''
})
const methods = computed((): { value: PublicationMethod, label: string }[] => {
  const options: { value: PublicationMethod, label: string }[] = [{ value: 'manual', label: t('deploymentManual') }]
  if (capabilities.value?.git || publication.value) options.push({ value: 'git', label: 'Git' })
  return options
})
const endpoint = computed(() => {
  const endpoint = settings.value?.config.data.endpoint
  return endpoint && /^https?:\/\//i.test(endpoint) ? endpoint : undefined
})
const upstream = computed(() => settings.value?.target)
const branchPlaceholder = computed(() => (! remote.value.trim() || remote.value.trim() === upstream.value?.remote) ? upstream.value?.branch : undefined)
const targetStatus = computed(() => {
  const enteredRemote = remote.value.trim()
  const enteredBranch = branch.value.trim()
  if (enteredRemote && enteredBranch) return undefined
  const actualRemote = enteredRemote || upstream.value?.remote
  const actualBranch = enteredBranch || branchPlaceholder.value
  if (! actualRemote || ! actualBranch) return { value: '', label: 'deploymentTargetMissing' } as const
  return {
    value: `${actualRemote}/${actualBranch}`,
    label: ! enteredRemote && ! enteredBranch ? 'deploymentDefaultUpstream' : ! enteredRemote ? 'deploymentDefaultRemote' : 'deploymentDefaultBranch',
  } as const
})
const save = async () => {
  if (siteInvalid.value) return
  const url = site.value.trim() || undefined
  const deployment: DeploymentSettings | null = git.value
    ? { using: 'git', site: url, remote: remote.value.trim() || undefined, branch: branch.value.trim() || undefined }
    : url ? { site: url } : null
  if (await saveSettings({ deployment })) notice.value = message('deploymentSettingsSaved')
}
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsDeployment')">
    <p v-if="! settings && busy" role="status">{{ t('loading') }}</p>
    <p v-if="settings && ! settings.writable" class="muted">{{ t('projectSettingsReadOnly') }}</p>
    <p v-if="error" role="alert" class="error">{{ error() }}</p>
    <div v-if="error && ! settings" class="actions">
      <button type="button" :disabled="busy" @click="load">{{ t('reload') }}</button>
    </div>
    <form v-if="settings" class="fields" @submit.prevent="save">
      <div class="fields setting-field">
        <label>{{ t('deploymentSite') }}
          <input v-model="site" type="url" :disabled="busy || ! settings.writable" :aria-invalid="siteInvalid || undefined"
            :aria-describedby="siteInvalid || ! site.trim() && endpoint ? siteStatusId : undefined" :placeholder="endpoint ?? 'https://example.com/'" />
        </label>
        <p v-if="siteInvalid" :id="siteStatusId" class="error setting-status">{{ t('deploymentSiteInvalid') }}</p>
        <i18n-t v-else-if="! site.trim() && endpoint" :id="siteStatusId" keypath="deploymentDefaultEndpoint" tag="p" scope="global" class="muted setting-status">
          <template #endpoint><code>{{ endpoint }}</code></template>
        </i18n-t>
      </div>
      <AppSelect v-model="method" :label="t('deploymentMethod')" :options="methods" :disabled="busy || ! settings.writable || methods.length === 1" />
      <div v-if="git" class="target-fields">
        <label>{{ t('deploymentRemote') }} <input v-model="remote" spellcheck="false" :placeholder="upstream?.remote" :disabled="busy || ! settings.writable" :aria-describedby="targetStatus ? targetStatusId : undefined" /></label>
        <label>{{ t('deploymentBranch') }} <input v-model="branch" spellcheck="false" :placeholder="branchPlaceholder" :disabled="busy || ! settings.writable" :aria-describedby="targetStatus ? targetStatusId : undefined" /></label>
        <i18n-t v-if="targetStatus?.value" :id="targetStatusId" :keypath="targetStatus.label" tag="p" scope="global" class="muted setting-status target-status">
          <template #target><code>{{ targetStatus.value }}</code></template>
        </i18n-t>
        <p v-else-if="targetStatus" :id="targetStatusId" class="muted setting-status target-status">{{ t(targetStatus.label) }}</p>
      </div>
      <div v-if="settings.writable" class="actions">
        <button type="submit" class="primary" :disabled="busy || stale || siteInvalid || ! dirty">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="load">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset">{{ t('resetChanges') }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.setting-field { gap: .35rem; }
.target-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .35rem .75rem; }
.target-status { grid-column: 1 / -1; }
.setting-status { font-size: .85rem; }
</style>
