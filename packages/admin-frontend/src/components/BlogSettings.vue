<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import { BlogFavicon } from '@albaz/schema'
import defaultIcon from '@albaz/frontend-shared/albaz.svg'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import ContentPreview from './ContentPreview.vue'
import AppIcon from './AppIcon.vue'

const { client, snapshot, notice, capabilities } = useAdmin()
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
watch(favicon, (value, _, onCleanup) => {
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
const canSave = computed(() => ! busy.value && ! stale.value && dirty.value && !! title.value.trim() && ! invalidFavicon.value)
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
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}

const save = async () => {
  if (! original.value || ! canSave.value) return
  const before = original.value.manifest.blog
  busy.value = true
  error.value = undefined
  try {
    const footer = html.value.trim() ? { ...before.footer, html: html.value } : null
    const result = await client.updateBlog({
      expectedManifestRevision: original.value.revision, commit: false,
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
    notice.value = message('blogSettingsSaved')
  }
  catch (cause) {
    stale.value = cause instanceof ApiError && cause.code === 'revision_conflict'
    error.value = stale.value ? message('blogSettingsConflict') : describeError(cause)
  }
  finally { busy.value = false }
}
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsBlog')">
    <form v-if="original" class="fields" @submit.prevent="save">
      <label>{{ t('blogTitle') }}<input v-model="title" required :disabled="busy" /></label>
      <div>
        <label :for="faviconId">{{ t('blogFavicon') }}</label>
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
        <p :id="faviconHelp" :class="invalidFavicon ? 'error' : 'muted'" aria-live="polite">{{ t(invalidFavicon ? 'invalidFavicon' : iconError ?? 'faviconHelp') }}</p>
      </div>
      <div class="footer-field">
        <div class="footer-heading">
          <label :for="footerId">{{ t('footerHtml') }}</label>
          <button type="button" class="preview-toggle" :disabled="! html.trim()" :aria-expanded="showPreview" @click="preview = ! preview">
            <AppIcon name="eye" />{{ t('preview') }}
          </button>
        </div>
        <textarea :id="footerId" v-model="html" rows="4" spellcheck="false" :disabled="busy" />
        <ContentPreview v-if="showPreview" class="footer-preview" :text="html" media-type="text/html" :label="t('footerPreview')" />
      </div>
      <p v-if="error" class="error" role="alert">{{ error() }}</p>
      <div class="actions">
        <button type="submit" class="primary" :disabled="! canSave">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="reload">{{ t('discardAndReload') }}</button>
        <button v-else type="button" :disabled="busy || ! dirty" @click="reset(original)">{{ t('resetChanges') }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.favicon-field { display: flex; gap: .5rem; margin-top: .3rem; font-size: .875rem; }
.favicon-field input { min-width: 0; flex: 1; }
.favicon-preview {
  display: grid; place-items: center; width: var(--control-height); height: var(--control-height);
  border: 1px solid var(--border); border-radius: .3rem; background: var(--input); color: var(--muted);
}
.favicon-preview img { width: 1.5rem; height: 1.5rem; object-fit: contain; }
.footer-field { display: flex; flex-direction: column; font-size: .875rem; }
.footer-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: .3rem; }
.preview-toggle {
  display: inline-flex; align-items: center; gap: .35rem; min-height: 1.875rem;
  padding: .2rem .5rem; border: 0; background: transparent; color: var(--link);
}
.preview-toggle:hover:not(:disabled), .preview-toggle[aria-expanded="true"] { background: var(--accent-soft); }
@media (pointer: coarse) { .preview-toggle { min-height: 2.75rem; } }
.footer-preview { --pane-height: 10rem; margin-top: .5rem; }
textarea { font-family: ui-monospace, monospace; }
</style>
