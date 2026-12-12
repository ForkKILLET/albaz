<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { AdminCreatePost, AdminUpdatePost } from '@albaz/schema'
import type { PostSnapshot, MutationResult } from '@albaz/admin-core/models'
import { ApiError, errorMessage } from '../api'
import { useAdmin } from '../context'
import { createCommand, draftChanged, emptyDraft, postDraft, updateCommand } from '../editor'
import type { PostDraft } from '../editor'
import ContentPreview from '../components/ContentPreview.vue'
import AppSelect from '../components/AppSelect.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ id?: string }>()
const { t, d, n, message, describeError } = useAdminI18n()
const { client, snapshot, capabilities, refresh, notice } = useAdmin()
const router = useRouter()
const draft = reactive(emptyDraft())
const baseline = shallowRef<PostDraft>(emptyDraft())
const original = shallowRef<PostSnapshot>()
const creationRevision = ref('')
const loading = ref(true)
const busy = ref(false)
const error = ref<UiMessage>()
const validation = ref<Record<string, UiMessage>>({})
const conflict = ref(false)
const latest = shallowRef<PostSnapshot>()
const savedButUnavailable = ref(false)
const tabs = ['content', 'metadata'] as const
type EditorTab = typeof tabs[number]
const activeTab = ref<EditorTab>(props.id === undefined ? 'metadata' : 'content')
const editorId = useId()
const tabId = (tab: EditorTab) => `${editorId}-tab-${tab}`
const panelId = (tab: EditorTab) => `${editorId}-panel-${tab}`
const mode = ref<'source' | 'preview' | 'split'>('source')
const source = useTemplateRef('source')
const preview = useTemplateRef('preview')
const errorNotice = useTemplateRef('errorNotice')
const tagField = useTemplateRef('tagField')
const mediaOptions = [{ value: 'text/markdown', label: 'Markdown' }, { value: 'text/html', label: 'HTML' }] as const
const tagInput = ref('')
const commit = ref<boolean | undefined>()
const commitMessage = ref('')
const contentPathEdited = ref(false)
const isNew = computed(() => props.id === undefined)
const dirty = computed(() => ! savedButUnavailable.value && (draftChanged(baseline.value, draft) || !! tagInput.value.trim()))
const shouldCommit = computed(() => commit.value ?? capabilities.value?.autoCommit ?? false)
const commitOptions = () => ({ ...(commit.value !== undefined ? { commit: commit.value } : {}), ...(shouldCommit.value && commitMessage.value.trim() ? { message: commitMessage.value.trim() } : {}) })
const syncDraft = (next: PostDraft) => {
  Object.assign(draft, next, { tags: [...next.tags] })
  baseline.value = { ...next, tags: [...next.tags] }
}

const load = async () => {
  loading.value = true
  error.value = undefined
  validation.value = {}
  try {
    if (props.id !== undefined) {
      const current = await client.post(props.id)
      original.value = current
      syncDraft(postDraft(current))
    }
    else {
      const current = await client.snapshot()
      snapshot.value = current
      creationRevision.value = current.revision
      syncDraft(emptyDraft())
      contentPathEdited.value = false
    }
    savedButUnavailable.value = false
    conflict.value = false
    latest.value = undefined
    tagInput.value = ''
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

watch(() => [draft.routePath, draft.mediaType] as const, ([routePath, mediaType]) => {
  if (isNew.value && ! contentPathEdited.value) {
    const extension = mediaType === 'text/html' ? '.html' : '.md'
    draft.contentPath = routePath ? routePath.endsWith(extension) ? routePath : routePath + extension : ''
  }
})

const addTag = () => {
  const value = tagInput.value.trim()
  if (value && ! draft.tags.includes(value)) draft.tags.push(value)
  tagInput.value = ''
}

const removeTag = (index: number) => {
  draft.tags.splice(index, 1)
  tagField.value?.focus()
}

const navigateTabs = (event: KeyboardEvent, current: EditorTab) => {
  let next: EditorTab
  if (event.key === 'Home') next = 'content'
  else if (event.key === 'End') next = 'metadata'
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = current === 'content' ? 'metadata' : 'content'
  else return
  event.preventDefault()
  activeTab.value = next
  document.getElementById(tabId(next))?.focus()
}

const revealMetadataError = async (feedback: UiMessage) => {
  error.value = feedback
  activeTab.value = 'metadata'
  await nextTick()
  errorNotice.value?.focus()
}

// Ignore the scroll event caused by moving the other pane (including pixel rounding).
const mirrored = new WeakMap<Element, number>()
const syncScroll = (from?: Element | null, to?: Element | null) => {
  if (activeTab.value !== 'content' || mode.value !== 'split' || ! from || ! to) return
  const previous = mirrored.get(from)
  mirrored.delete(from)
  if (previous !== undefined && Math.abs(from.scrollTop - previous) <= 1) return
  const range = from.scrollHeight - from.clientHeight
  if (range <= 0) return
  const progress = Math.min(1, Math.max(0, from.scrollTop / range))
  const target = progress * Math.max(0, to.scrollHeight - to.clientHeight)
  if (Math.abs(to.scrollTop - target) <= 1) return
  to.scrollTop = target
  mirrored.set(to, to.scrollTop)
}

const mutationNotice = (result: MutationResult) => result.gitCommit?.state === 'committed'
  ? message('savedAndCommitted')
  : message('saved')

const save = async () => {
  if (loading.value || busy.value || savedButUnavailable.value || conflict.value || (! isNew.value && ! dirty.value)) return
  if (! isNew.value && ! original.value) return
  addTag()
  validation.value = {}
  error.value = undefined
  const command = isNew.value
    ? AdminCreatePost.safeParse({ ...createCommand(creationRevision.value, draft), ...commitOptions() })
    : AdminUpdatePost.safeParse({ ...updateCommand(original.value!, draft), ...commitOptions() })
  if (! command.success) {
    validation.value = Object.fromEntries(command.error.issues.map(issue => {
      const path = issue.path.join('.')
      return [path, ['routePath', 'patch.routePath', 'content.path'].includes(path) ? message('invalidPath') : () => issue.message]
    }))
    await revealMetadataError(message('checkFields'))
    return
  }
  busy.value = true
  try {
    let result: MutationResult
    let createdId: string | undefined
    if (isNew.value) {
      const created = await client.createPost(AdminCreatePost.parse(command.data))
      createdId = created.id
      result = created
    }
    else result = await client.updatePost(props.id!, AdminUpdatePost.parse(command.data))
    syncDraft(draft)
    notice.value = mutationNotice(result)
    // The mutation has already succeeded. A subsequent refresh failure must not cause a duplicate save.
    try {
      await refresh()
      if (createdId !== undefined) {
        busy.value = false
        await router.replace({ name: 'edit', params: { id: createdId } })
      }
      else {
        original.value = await client.post(props.id!)
        syncDraft(postDraft(original.value))
      }
    }
    catch (cause) {
      savedButUnavailable.value = true
      error.value = message('savedReloadFailed', {}, errorMessage(cause))
    }
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') {
      conflict.value = true
      error.value = message('conflict')
    }
    else if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      savedButUnavailable.value = true
      error.value = message('commitFailed', {}, cause.message)
      notice.value = message('reviewGit')
    }
    else if (cause instanceof ApiError && ['manifest_invalid', 'content_already_exists'].includes(cause.code)) {
      await revealMetadataError(describeError(cause))
    }
    else error.value = describeError(cause)
  }
  finally { busy.value = false }
}

const compareLatest = async () => {
  if (! props.id) return
  try { latest.value = await client.post(props.id) }
  catch (cause) { error.value = describeError(cause) }
}

const reload = async () => {
  if (busy.value || (dirty.value && ! window.confirm(t('confirmReload')))) return
  await load()
}

const refreshCreationRevision = async () => {
  if (! isNew.value || busy.value) return
  busy.value = true
  try {
    const current = await client.snapshot()
    snapshot.value = current
    creationRevision.value = current.revision
    conflict.value = false
    error.value = undefined
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}

const remove = async () => {
  if (! original.value || busy.value || dirty.value || conflict.value || savedButUnavailable.value) return
  if (! window.confirm(t('confirmRemove', { title: original.value.post.title }))) return
  busy.value = true
  error.value = undefined
  try {
    const result = await client.removePost(original.value.post.id, { expectedManifestRevision: original.value.manifestRevision, ...commitOptions() })
    notice.value = message('removed', { path: result.retainedContentPath })
    busy.value = false
    await router.push('/')
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') conflict.value = true
    if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      savedButUnavailable.value = true
      notice.value = message('removedCommitFailed')
    }
    error.value = describeError(cause)
  }
  finally { busy.value = false }
}

const leave = () => ! busy.value && (! dirty.value || window.confirm(t('confirmDiscard')))
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty.value || busy.value) event.preventDefault() }
const shortcuts = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void save()
  }
}
onMounted(() => {
  void load()
  window.addEventListener('beforeunload', beforeUnload)
  window.addEventListener('keydown', shortcuts)
})
onUnmounted(() => {
  window.removeEventListener('beforeunload', beforeUnload)
  window.removeEventListener('keydown', shortcuts)
})

const fieldError = (...keys: string[]) => keys.map(key => validation.value[key]).find(Boolean)?.()
</script>

<template>
  <div class="page-heading">
    <div>
      <RouterLink to="/" class="back-link">{{ t('backToPosts') }}</RouterLink>
      <h1>{{ isNew ? t('newPost') : draft.title || t('editPost') }}</h1>
      <p class="muted" v-if="! isNew && original"><time :datetime="original.post.updatedAt">{{ t('updatedAt', { date: d(new Date(original.post.updatedAt), 'datetime') }) }}</time></p>
    </div>
    <div class="actions">
      <span v-if="dirty" class="unsaved" role="status">{{ t('unsaved') }}</span>
      <button v-if="! isNew && ! savedButUnavailable" :disabled="busy || loading" @click="reload">{{ t('reload') }}</button>
      <button class="primary" :disabled="busy || loading || conflict || savedButUnavailable || (! isNew && (! original || ! dirty))" @click="save">{{ t(busy ? 'saving' : isNew ? 'createPost' : 'save') }}</button>
    </div>
  </div>
  <p v-if="loading" role="status">{{ t('loadingArticle') }}</p>
  <template v-else>
    <div v-if="error" class="editor-error">
      <p ref="errorNotice" class="error" role="alert" tabindex="-1">{{ error() }}</p>
      <div class="actions" v-if="conflict">
        <button v-if="! isNew" @click="compareLatest">{{ t('compareLatest') }}</button>
        <button v-if="isNew" @click="refreshCreationRevision">{{ t('keepDraft') }}</button>
        <button v-else @click="reload">{{ t('discardAndReload') }}</button>
      </div>
      <RouterLink v-if="savedButUnavailable" to="/">{{ t('returnToPosts') }}</RouterLink>
      <div v-if="latest" class="comparison">
        <div><h2>{{ t('yourDraft') }}</h2><pre>{{ JSON.stringify({ ...draft, text: undefined }, null, 2) }}</pre><pre>{{ draft.text }}</pre></div>
        <div><h2>{{ t('latestOnDisk') }}</h2><pre>{{ JSON.stringify({ ...postDraft(latest), text: undefined }, null, 2) }}</pre><pre>{{ latest.content.text }}</pre></div>
      </div>
    </div>
    <form v-if="isNew ? creationRevision : original" class="editor" @submit.prevent="save">
      <div class="editor-tabs" role="tablist" :aria-label="t('editor')">
        <button v-for="tab in tabs" :id="tabId(tab)" :key="tab" type="button" role="tab"
          :aria-selected="activeTab === tab" :aria-controls="panelId(tab)" :tabindex="activeTab === tab ? 0 : -1"
          @click="activeTab = tab" @keydown="navigateTabs($event, tab)">{{ t(tab) }}</button>
      </div>
      <section v-show="activeTab === 'metadata'" :id="panelId('metadata')" role="tabpanel" :aria-labelledby="tabId('metadata')" class="metadata">
        <fieldset class="metadata-fields" :aria-label="t('postMetadata')" :disabled="busy || savedButUnavailable">
          <label>{{ t('title') }} <input v-model="draft.title" :placeholder="t('articleTitle')" /></label>
          <div class="tag-editor">
            <label for="tag-input">{{ t('tags') }}</label>
            <div v-if="draft.tags.length" class="tags">
              <span v-for="(tag, index) in draft.tags" :key="index" class="tag editable-tag">
                <span class="tag-label">{{ tag }}</span>
                <button type="button" class="tag-remove" :aria-label="t('removeTag', { tag })" @click="removeTag(index)"><span aria-hidden="true">×</span></button>
              </span>
            </div>
            <div class="actions tag-input"><input id="tag-input" ref="tagField" v-model="tagInput" :placeholder="t('addTag')" @keydown.enter.prevent="addTag" /><button type="button" :disabled="! tagInput.trim()" @click="addTag">{{ t('add') }}</button></div>
          </div>
          <label class="full-width">{{ t('summary') }} <textarea v-model="draft.summary" rows="2" :placeholder="t('summaryPlaceholder')"></textarea></label>
          <div class="file-fields full-width">
            <label>
              {{ t('routePath') }}
              <input v-model="draft.routePath" spellcheck="false" :aria-invalid="!! fieldError('routePath', 'patch.routePath')" :aria-describedby="fieldError('routePath', 'patch.routePath') ? 'route-path-error route-path-help' : 'route-path-help'" placeholder="notes/hello" />
              <span v-if="fieldError('routePath', 'patch.routePath')" id="route-path-error" class="error">{{ fieldError('routePath', 'patch.routePath') }}</span>
              <span id="route-path-help" class="muted">{{ t('routeHelp') }}</span>
            </label>
            <label v-if="isNew">
              {{ t('contentPath') }}
              <input v-model="draft.contentPath" spellcheck="false" :aria-invalid="!! fieldError('content.path')" :aria-describedby="fieldError('content.path') ? 'content-path-error content-path-help' : 'content-path-help'" @input="contentPathEdited = true" />
              <span v-if="fieldError('content.path')" id="content-path-error" class="error">{{ fieldError('content.path') }}</span>
              <span id="content-path-help" class="muted">{{ t('contentPathHelp') }}</span>
            </label>
            <dl v-else class="file-path">
              <dt>{{ t('contentPath') }}</dt>
              <dd><code>{{ draft.contentPath }}</code></dd>
            </dl>
            <AppSelect v-model="draft.mediaType" :label="t('mediaType')" :options="mediaOptions" :disabled="busy || savedButUnavailable" />
          </div>
        </fieldset>
      </section>
      <section v-show="activeTab === 'content'" :id="panelId('content')" role="tabpanel" :aria-labelledby="tabId('content')" class="body-editor">
        <div v-if="draft.routePath || draft.tags.length" class="metadata-overview" role="group" :aria-label="t('postSummary')">
          <code v-if="draft.routePath" class="muted">/{{ draft.routePath }}</code>
          <span v-if="draft.tags.length" class="tags">
            <span v-for="(tag, index) in draft.tags" :key="index" class="tag">{{ tag }}</span>
          </span>
        </div>
        <div class="editor-toolbar">
          <div class="mode-switch" role="group" :aria-label="t('editorMode')">
            <button type="button" v-for="value in (['source', 'preview', 'split'] as const)" :key="value" :aria-pressed="mode === value" @click="mode = value">{{ t(value) }}</button>
          </div>
          <span class="muted media-label">{{ draft.mediaType }}</span>
        </div>
        <div class="editor-panes" :class="'mode-' + mode">
          <textarea v-if="mode !== 'preview'" ref="source" v-model="draft.text" class="source" :aria-label="t('articleContent')" spellcheck="false" :placeholder="t('bodyPlaceholder')" :disabled="busy || savedButUnavailable" @scroll.passive="syncScroll(source, preview?.getScroller())"></textarea>
          <ContentPreview v-if="mode !== 'source'" ref="preview" :text="draft.text" :media-type="draft.mediaType" @scroll="syncScroll($event, source)" @ready="syncScroll(source, preview?.getScroller())" />
        </div>
        <div class="editor-hint muted">
          <span>{{ t('editorHint', { count: n(draft.text.length) }, draft.text.length) }}</span>
          <span v-if="mode !== 'source'">{{ t('previewHint') }}</span>
        </div>
      </section>
      <fieldset v-if="capabilities?.git" class="save-options" :disabled="busy || savedButUnavailable">
        <legend>{{ t('saveOptions') }}</legend>
        <label class="check-label"><input type="checkbox" :checked="shouldCommit" @change="commit = ($event.target as HTMLInputElement).checked" /> {{ t('commitOnSave') }}</label>
        <label v-if="shouldCommit">{{ t('commitMessage') }} <input v-model="commitMessage" :placeholder="t('commitPlaceholder')" /></label>
      </fieldset>
      <section v-if="! isNew" class="remove-post" :aria-label="t('postRemoval')">
        <button type="button" class="danger-button" :disabled="busy || savedButUnavailable || dirty || conflict" @click="remove">{{ t('removePost') }}</button>
        <p class="muted small">{{ t('retained') }}</p>
      </section>
    </form>
  </template>
</template>

<style scoped>
.back-link { display: inline-block; font-size: .85rem; margin-bottom: .4rem; }
.unsaved { color: var(--warning); font-size: .85rem; }
.editor { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
.editor-tabs { display: flex; gap: .25rem; border-bottom: 1px solid var(--border); }
.editor-tabs button { background: transparent; border-color: transparent; border-radius: .3rem .3rem 0 0; padding-inline: 1rem; }
.editor-tabs button[aria-selected="true"] { border-bottom-color: var(--color-primary); box-shadow: inset 0 -1px var(--color-primary); background: var(--accent-soft); color: var(--link); }
.editor-tabs button:hover:not([aria-selected="true"]) { background: var(--input); }
.body-editor { min-width: 0; }
.editor-toolbar { display: flex; justify-content: space-between; align-items: center; gap: .75rem; margin-bottom: .65rem; flex-wrap: wrap; }
.mode-switch { display: flex; gap: .25rem; flex-wrap: wrap; }
.mode-switch button[aria-pressed="true"] { border-color: var(--color-primary); color: var(--link); background: color-mix(in srgb, var(--color-primary) 12%, var(--input)); }
.media-label, .editor-hint, .small { font-size: .8rem; }
.editor-panes { --pane-height: max(50vh, 28rem); display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
.mode-split { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.source { min-height: 28rem; height: var(--pane-height); width: 100%; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9rem; line-height: 1.6; padding: 1rem; }
.mode-split .source { resize: none; }
.editor-hint { margin-top: .5rem; display: flex; flex-wrap: wrap; justify-content: space-between; gap: .25rem 1rem; }
.metadata { border: 1px solid var(--border); border-radius: .3rem; min-width: 0; }
.metadata-overview { display: flex; align-items: baseline; flex-wrap: wrap; gap: .35rem .65rem; margin-bottom: .75rem; min-width: 0; font-size: .875rem; overflow-wrap: anywhere; }
.metadata-fields { border: 0; padding: 1rem; min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: .75rem 1rem; }
.file-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: .75rem 1rem; padding-top: .75rem; border-top: 1px solid var(--border); }
.file-path { display: grid; gap: .3rem; min-width: 0; font-size: .875rem; }
.file-path dd { padding: .45rem 0; color: var(--muted); overflow-wrap: anywhere; }
.save-options, .remove-post { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem; min-width: 0; padding: .75rem 0 0; border: 0; border-top: 1px solid var(--border); }
.save-options legend { padding-inline-end: .5rem; font-weight: 600; }
.save-options label:not(.check-label) { flex: 0 1 22rem; }
.full-width { grid-column: 1 / -1; }
.tag-editor { display: grid; gap: .5rem; }
.editable-tag { --remove-target: max(24px, 1.5rem); position: relative; padding-inline-end: calc(var(--remove-target) + .15rem); }
.tag-label { min-width: 0; }
.tag-remove {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 0;
  display: flex;
  justify-content: end;
  inline-size: var(--remove-target);
  min-height: 0;
  border: 0;
  padding: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
}
.tag-remove::before {
  /* Keep a 24px hit area without painting outside the chip. */
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 50%;
  height: max(24px, 100%);
  transform: translateY(-50%);
}
.tag-remove span {
  display: grid;
  place-items: center;
  block-size: 100%;
  aspect-ratio: 1;
  max-inline-size: 100%;
  border-radius: inherit;
}
.tag-remove:hover:not(:disabled) span { background: var(--accent-soft); }
.tag-remove:focus-visible { outline: none; }
.tag-remove:focus-visible span { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tag-input { flex-wrap: nowrap; max-width: 25rem; }
.tag-input input { flex: 1; }
.check-label { min-height: var(--control-height); flex-direction: row; align-items: center; gap: .5rem; cursor: pointer; }
.danger-button { color: var(--danger); }
.editor-error { border: 1px solid var(--border); padding: 1rem; margin-bottom: 1rem; display: grid; gap: .75rem; }
.comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.comparison pre { background: var(--input); padding: .5rem; margin-top: .5rem; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 750px) { .mode-split { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 600px) { .metadata-fields, .file-fields, .comparison { grid-template-columns: minmax(0, 1fr); } }
</style>
