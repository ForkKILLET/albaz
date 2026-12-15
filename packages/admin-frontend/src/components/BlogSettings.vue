<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import { BlogFavicon, MANIFEST_PATH, type BlogCommitPlan, type CommitVersions } from '@albaz/schema'
import defaultIcon from '@albaz/frontend-shared/albaz.svg'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import ContentPreview from './ContentPreview.vue'
import AppIcon from './AppIcon.vue'
import IconButton from './IconButton.vue'
import { useCommitFlow, versionChoices } from '../commit'
import PendingAsset from './PendingAsset.vue'
import SaveActions from './SaveActions.vue'
import CommitDialog from './CommitDialog.vue'

const emit = defineEmits<{ dirty: [value: boolean] }>()
const { client, snapshot, toast, capabilities, commitOnSave, customCommitMessage } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const original = shallowRef<BlogSnapshot>()
const title = ref('')
const favicon = ref('')
const faviconId = useId()
const faviconHelp = useId()
const invalidFavicon = computed(() => !! favicon.value && ! BlogFavicon.safeParse(favicon.value).success)
const iconSrc = ref('')
const iconError = ref<'faviconUnavailable' | 'faviconNeedsSite'>()
let site: Promise<string | undefined> | undefined
const refreshKey = ref(0)
watch([favicon, refreshKey], ([value], _, onCleanup) => {
  iconSrc.value = value ? '' : defaultIcon
  iconError.value = undefined
  if (! value || invalidFavicon.value) return
  const controller = new AbortController()
  const { signal } = controller
  let localUrl: string | undefined
  const timer = setTimeout(async () => {
    try {
      if (/^https?:\/\//i.test(value)) {
        iconSrc.value = value
      }
      else if (value.startsWith('/')) {
        // The data endpoint can be hosted on a different origin from the blog.
        if (capabilities.value?.projectSettings) site ??= client.projectSettings().then(settings => settings.config.deployment?.site)
        const base = await site
        if (signal.aborted) return
        if (! base) iconError.value = 'faviconNeedsSite'
        else iconSrc.value = new URL(value.split('/').map(encodeURIComponent).join('/'), base).href
      }
      else {
        const blob = await client.previewImage(value, signal, 'favicon')
        if (signal.aborted) return
        if (! blob) iconError.value = 'faviconUnavailable'
        else {
          localUrl = URL.createObjectURL(blob)
          iconSrc.value = localUrl
        }
      }
    }
    catch {
      if (! signal.aborted) iconError.value = 'faviconUnavailable'
    }
  }, 300)
  onCleanup(() => {
    clearTimeout(timer)
    controller.abort()
    if (localUrl) URL.revokeObjectURL(localUrl)
  })
}, { immediate: true })
const html = ref('')
const footerId = useId()
const preview = ref(false)
const showPreview = computed(() => preview.value && !! html.value.trim())
const busy = ref(false)
const stale = ref(false)
const error = shallowRef<UiMessage>()
const dirty = computed(() => {
  const blog = original.value?.manifest.blog
  return !! blog && (title.value !== blog.title || favicon.value !== (blog.favicon ?? '') || html.value !== (blog.footer?.html ?? ''))
})
watch(dirty, value => emit('dirty', value))
onBeforeUnmount(() => emit('dirty', false))
const actions = useTemplateRef('actions')
const plan = shallowRef<BlogCommitPlan>()
const planError = shallowRef<UiMessage>()
const faviconWarning = shallowRef<UiMessage>()
const { run, committing, activeFile, confirmingFile, requestFile, confirmFile } = useCommitFlow(busy, error, () => { refreshKey.value++ })
const pendingItems = computed(() => [
  ...(plan.value?.settingsChanged ? [{ label: t('blogSettings'), staging: plan.value.settingsStaging }] : []),
  ...(plan.value?.faviconChanged ? [{ label: favicon.value, asset: favicon.value, staging: plan.value.faviconStaging }] : []),
])
const choices = computed(() => versionChoices([
  { path: MANIFEST_PATH, label: t('blogSettings'), staging: dirty.value && plan.value?.settingsStaging ? { state: 'partial' } : plan.value?.settingsStaging },
  { path: favicon.value, staging: plan.value?.faviconStaging },
]))
const commitOnly = computed(() => ! dirty.value && !! (plan.value?.settingsChanged || plan.value?.faviconChanged))
const disabled = computed(() => busy.value || stale.value || (! dirty.value && ! commitOnly.value) || ! title.value.trim() || invalidFavicon.value)
const commitDisabled = computed(() => !! capabilities.value?.git && (commitOnSave.value || commitOnly.value) && ! plan.value?.branch)
watch([favicon, refreshKey, () => capabilities.value?.git], ([value, , git], old, onCleanup) => {
  plan.value = undefined
  planError.value = undefined
  faviconWarning.value = undefined
  if (! git || invalidFavicon.value) return
  const controller = new AbortController()
  const timer = setTimeout(async () => {
    try {
      const result = await client.blogCommitPlan(value, controller.signal)
      if (controller.signal.aborted) return
      plan.value = result
      if (! result.branch) planError.value = message('checkoutBranch')
    }
    catch (cause) {
      if (controller.signal.aborted) return
      const code = cause instanceof ApiError ? cause.code : ''
      if (code === 'git_ignored_path') faviconWarning.value = message('faviconIgnored')
      else if (code === 'git_favicon_missing') faviconWarning.value = message('faviconMissing')
      else planError.value = describeError(cause)
    }
  }, old.length && old[0] !== value ? 300 : 0)
  onCleanup(() => { clearTimeout(timer); controller.abort() })
}, { immediate: true })
const canDiscard = () => ! dirty.value || window.confirm(t('confirmDiscard'))
const leave = () => ! busy.value && canDiscard()
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)

const reset = (current: BlogSnapshot) => {
  original.value = current
  title.value = current.manifest.blog.title
  favicon.value = current.manifest.blog.favicon ?? ''
  html.value = current.manifest.blog.footer?.html ?? ''
  stale.value = false
  preview.value = false
  error.value = undefined
}
if (snapshot.value) reset(snapshot.value)

const reload = async () => {
  if (! canDiscard()) return
  busy.value = true
  try {
    const current = await client.snapshot()
    snapshot.value = current
    reset(current)
    refreshKey.value++
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}

const save = async (commit: boolean, summary?: string, versions?: CommitVersions) => {
  if (! original.value || disabled.value || (commit && commitDisabled.value)) return
  const before = original.value.manifest.blog
  if (commitOnly.value && plan.value) return run({ type: 'blog' }, plan.value.revision, summary, versions)
  busy.value = true
  error.value = undefined
  toast.value = undefined
  try {
    const footer = html.value.trim() ? { ...before.footer, html: html.value } : null
    const result = await client.updateBlog({
      expectedManifestRevision: original.value.revision, commit, message: summary, versions,
      expectedCommitRevision: commit ? plan.value?.revision : undefined,
      ...(title.value !== before.title ? { title: title.value } : {}),
      ...(favicon.value !== (before.favicon ?? '') ? { favicon: favicon.value || null } : {}),
      ...(html.value !== (before.footer?.html ?? '') ? { footer } : {}),
    })
    const blog = { ...before, title: title.value }
    if (favicon.value) blog.favicon = favicon.value
    else delete blog.favicon
    if (html.value !== (before.footer?.html ?? '')) {
      if (footer === null) delete blog.footer
      else blog.footer = footer
    }
    const saved = { manifest: { ...original.value.manifest, blog }, revision: result.manifestRevision }
    snapshot.value = original.value = saved
    toast.value = result.gitCommit?.state === 'committed'
      ? message('savedAndCommitted')
      : message('blogSettingsSaved')
    refreshKey.value++
  }
  catch (cause) {
    stale.value = cause instanceof ApiError && cause.code === 'revision_conflict'
    if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      try {
        const current = await client.snapshot()
        snapshot.value = current
        reset(current)
        error.value = message('commitFailed', {}, cause.message)
      }
      catch { stale.value = true; error.value = message('savedReloadFailed') }
    }
    else if (cause instanceof ApiError && cause.code === 'git_commit_plan_stale') error.value = message('pendingChanged')
    else error.value = stale.value ? message('blogSettingsConflict') : describeError(cause)
    if (commit) refreshKey.value++
  }
  finally { busy.value = committing.value = false }
}
const commitIcon = () => {
  const expectedRevision = plan.value?.revision
  const path = favicon.value
  if (! expectedRevision || ! plan.value?.branch || ! plan.value.faviconChanged) return
  requestFile({ type: 'asset', path }, expectedRevision, plan.value.faviconStaging)
}
const shortcut = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (dirty.value && ! actions.value?.confirming && ! confirmingFile.value) void save(false)
  }
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsBlog')">
    <form v-if="original" class="fields" @submit.prevent="dirty && actions?.request()">
      <Teleport to="#blog-actions">
        <IconButton v-if="dirty && ! stale" icon="x" :label="t('resetChanges')" :disabled="busy" @click="reset(original)" />
        <IconButton v-else icon="sync" :label="t(stale ? 'discardAndReload' : 'reload')" :disabled="busy" @click="reload" />
        <SaveActions ref="actions" :busy="busy && ! activeFile" :committing="committing && ! activeFile"
          :pending="pendingItems" :asset-disabled="busy || ! plan?.branch" @asset="commitIcon" :disabled="disabled" :commit-disabled="commitDisabled"
          :commit-only="commitOnly" :choices="choices" @save="save" @commit="(summary, versions) => save(true, summary, versions)" />
      </Teleport>
      <button type="submit" hidden></button>
      <p v-if="error || planError" class="error" role="alert">{{ error?.() ?? planError?.() }}</p>
      <label>{{ t('blogTitle') }}<input v-model="title" required :disabled="busy" /></label>
      <div>
        <div class="field-heading">
          <label :for="faviconId">{{ t('blogFavicon') }}</label>
          <PendingAsset v-if="plan?.faviconChanged" :path="favicon" :committing="!! activeFile"
            :disabled="busy || ! plan.branch" @click="commitIcon" />
        </div>
        <div class="favicon-field">
          <input :id="faviconId" v-model.trim="favicon" placeholder="images/favicon.svg" spellcheck="false" :disabled="busy"
            :aria-invalid="invalidFavicon || undefined" :aria-describedby="faviconHelp" />
          <span class="favicon-preview">
            <AppIcon v-if="invalidFavicon || iconError" name="x" />
            <img v-else-if="iconSrc" :key="iconSrc" :src="iconSrc" :alt="t('faviconPreview')" referrerpolicy="no-referrer"
              @error="iconError = 'faviconUnavailable'" />
            <AppIcon v-else name="ellipsis" :label="t('loading')" />
          </span>
        </div>
        <p :id="faviconHelp" :class="invalidFavicon || faviconWarning ? 'error' : 'muted'" aria-live="polite">
          {{ invalidFavicon ? t('invalidFavicon') : faviconWarning?.() ?? t(iconError ?? 'faviconHelp') }}
        </p>
      </div>
      <div class="footer-field">
        <div class="field-heading">
          <label :for="footerId">{{ t('footerHtml') }}</label>
          <button type="button" class="field-action" :disabled="! html.trim()" :aria-expanded="showPreview" @click="preview = ! preview">
            <AppIcon name="eye" />{{ t('preview') }}
          </button>
        </div>
        <textarea :id="footerId" v-model="html" rows="4" spellcheck="false" :disabled="busy" />
        <ContentPreview v-if="showPreview" class="footer-preview" :text="html" media-type="text/html" :label="t('footerPreview')" />
      </div>
    </form>
    <CommitDialog v-if="confirmingFile" :title="t('commitFile')" :custom="customCommitMessage" :choices="confirmingFile.choices" @confirm="confirmFile" @cancel="confirmingFile = undefined">
      <code v-if="! confirmingFile.choices?.length">{{ confirmingFile.scope.path }}</code>
    </CommitDialog>
  </section>
</template>

<style scoped>
.favicon-field { display: flex; gap: .5rem; font-size: .875rem; }
.favicon-field input { min-width: 0; flex: 1; }
.favicon-preview {
  display: grid; place-items: center; width: var(--control-height); height: var(--control-height);
  border: 1px solid var(--border); border-radius: .3rem; background: var(--input); color: var(--muted);
}
.favicon-preview img { width: 1.5rem; height: 1.5rem; object-fit: contain; }
.footer-field { display: flex; flex-direction: column; font-size: .875rem; }
.field-heading { display: flex; align-items: center; justify-content: space-between; min-height: 1.875rem; margin-bottom: .3rem; font-size: .875rem; }
.field-action {
  display: inline-flex; align-items: center; gap: .35rem; min-height: inherit;
  padding: .2rem .5rem; border: 0; background: transparent; color: var(--link);
}
.field-action:hover:not(:disabled), .field-action[aria-expanded="true"] { background: var(--accent-soft); }
@media (pointer: coarse) { .field-heading { min-height: 2.75rem; } }
.footer-preview { --pane-height: 10rem; margin-top: .5rem; }
textarea { font-family: ui-monospace, monospace; }
</style>
