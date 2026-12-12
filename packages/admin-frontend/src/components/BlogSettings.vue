<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import ContentPreview from './ContentPreview.vue'

const props = defineProps<{ disabled?: boolean }>()
const { client, snapshot, notice } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const original = shallowRef<BlogSnapshot>()
const title = ref('')
const html = ref('')
const preview = ref(false)
const busy = ref(false)
const stale = ref(false)
const error = shallowRef<UiMessage>()
const dirty = computed(() => !! original.value && (title.value !== original.value.manifest.blog.title || html.value !== (original.value.manifest.blog.footer?.html ?? '')))
const canDiscard = () => ! dirty.value || window.confirm(t('confirmDiscard'))
onBeforeRouteLeave(() => ! busy.value && canDiscard())

const edit = (current: BlogSnapshot) => {
  original.value = current
  title.value = current.manifest.blog.title
  html.value = current.manifest.blog.footer?.html ?? ''
  stale.value = false
  preview.value = false
  error.value = undefined
}

const reload = async () => {
  if (! canDiscard()) return
  busy.value = true
  try {
    const current = await client.snapshot()
    snapshot.value = current
    edit(current)
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}

const save = async () => {
  if (! original.value || props.disabled || busy.value || stale.value || ! dirty.value || ! title.value.trim()) return
  const before = original.value.manifest.blog
  busy.value = true
  error.value = undefined
  try {
    const footer = html.value.trim() ? { ...before.footer, html: html.value } : null
    const result = await client.updateBlog({
      expectedManifestRevision: original.value.revision, commit: false,
      ...(title.value !== before.title ? { title: title.value } : {}),
      ...(html.value !== (before.footer?.html ?? '') ? { footer } : {}),
    })
    const blog = { ...before, title: title.value }
    if (html.value !== (before.footer?.html ?? '')) {
      if (footer === null) delete blog.footer
      else blog.footer = footer
    }
    snapshot.value = { manifest: { ...original.value.manifest, blog }, revision: result.manifestRevision }
    original.value = undefined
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
  <section class="fields" :aria-label="t('blogSettings')">
    <div class="actions settings-heading">
      <h2>{{ t('blogSettings') }}</h2>
      <button v-if="snapshot && ! original" type="button" :disabled="disabled" @click="edit(snapshot)">{{ t('editBlogSettings') }}</button>
    </div>
    <form v-if="original" class="fields" @submit.prevent="save">
      <label>{{ t('blogTitle') }}<input v-model="title" required :disabled="busy" /></label>
      <label>{{ t('footerHtml') }}<textarea v-model="html" rows="4" spellcheck="false" :disabled="busy" /></label>
      <p class="muted">{{ t('footerHelp') }}</p>
      <div class="actions">
        <button type="button" :disabled="! html.trim()" :aria-pressed="preview" @click="preview = ! preview">{{ t('preview') }}</button>
      </div>
      <ContentPreview v-if="preview && html.trim()" class="footer-preview" :text="html" media-type="text/html" :label="t('footerPreview')" />
      <p v-if="error" class="error" role="alert">{{ error() }}</p>
      <div class="actions">
        <button type="submit" class="primary" :disabled="disabled || busy || stale || ! dirty || ! title.trim()">{{ t(busy ? 'saving' : 'save') }}</button>
        <button v-if="stale" type="button" :disabled="busy" @click="reload">{{ t('discardAndReload') }}</button>
        <button type="button" :disabled="busy" @click="original = undefined">{{ t('cancel') }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.settings-heading { justify-content: space-between; }
.footer-preview { --pane-height: 10rem; }
textarea { font-family: ui-monospace, monospace; }
</style>
