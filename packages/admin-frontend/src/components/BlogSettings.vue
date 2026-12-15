<script setup lang="ts">
import { computed, ref, shallowRef, useId } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import { BlogFavicon } from '@albaz/schema'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import ContentPreview from './ContentPreview.vue'

const { client, snapshot, notice } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const original = shallowRef<BlogSnapshot>()
const title = ref('')
const favicon = ref('')
const faviconHelp = useId()
const invalidFavicon = computed(() => !! favicon.value && ! BlogFavicon.safeParse(favicon.value).success)
const html = ref('')
const preview = ref(false)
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
        <label>{{ t('blogFavicon') }}
          <input v-model.trim="favicon" placeholder="images/favicon.svg" spellcheck="false" :disabled="busy"
            :aria-invalid="invalidFavicon || undefined" :aria-describedby="faviconHelp" />
        </label>
        <p :id="faviconHelp" :class="invalidFavicon ? 'error' : 'muted'">{{ t(invalidFavicon ? 'invalidFavicon' : 'faviconHelp') }}</p>
      </div>
      <label>{{ t('footerHtml') }}<textarea v-model="html" rows="4" spellcheck="false" :disabled="busy" /></label>
      <div class="actions">
        <button type="button" :disabled="! html.trim()" :aria-pressed="preview" @click="preview = ! preview">{{ t('preview') }}</button>
      </div>
      <ContentPreview v-if="preview && html.trim()" class="footer-preview" :text="html" media-type="text/html" :label="t('footerPreview')" />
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
.footer-preview { --pane-height: 10rem; }
textarea { font-family: ui-monospace, monospace; }
</style>
