<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter, type RouteLocationNormalized } from 'vue-router'
import { AdminCreatePost, AdminUpdatePost } from '@albaz/schema'
import type { PostSnapshot, MutationResult } from '@albaz/admin-core/models'
import { ApiError, errorMessage } from '../api'
import { useAdmin } from '../context'
import { postLocation } from '../post-route'
import { createCommand, draftChanges, emptyDraft, postDraft, updateCommand } from '../editor'
import type { PostDraft } from '../editor'
import ContentPreview from '../components/ContentPreview.vue'
import AppSelect from '../components/AppSelect.vue'
import CommitDialog from '../components/CommitDialog.vue'
import CommitHistory from '../components/CommitHistory.vue'
import AppIcon from '../components/AppIcon.vue'
import IconButton from '../components/IconButton.vue'
import MoveContent from '../components/MoveContent.vue'
import UnifiedDiff from '../components/UnifiedDiff.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ routePath?: string }>()
const { t, d, n, message, describeError } = useAdminI18n()
const { client, snapshot, capabilities, commitOnSave, customCommitMessage, publicationDrafts, refresh, notice } = useAdmin()
const router = useRouter()
const draft = reactive(emptyDraft())
const baseline = shallowRef<PostDraft>(emptyDraft())
const original = shallowRef<PostSnapshot>()
const id = computed(() => original.value?.post.id)
const isNew = computed(() => props.routePath === undefined)
const creationRevision = ref('')
const loading = ref(true)
const busy = ref(false)
const movingContent = ref(false)
const error = ref<UiMessage>()
const validation = ref<Record<string, UiMessage>>({})
const conflict = ref(false)
const latest = shallowRef<PostSnapshot>()
const savedButUnavailable = ref(false)
type EditorTab = 'content' | 'metadata' | 'history'
const tabs = computed<EditorTab[]>(() => id.value && capabilities.value?.git ? ['content', 'metadata', 'history'] : ['content', 'metadata'])
const activeTab = ref<EditorTab>(isNew.value ? 'metadata' : 'content')
const editorId = useId()
const unsavedId = `${editorId}-unsaved`
const tabId = (tab: EditorTab) => `${editorId}-tab-${tab}`
const panelId = (tab: EditorTab) => `${editorId}-panel-${tab}`
const mode = ref<'source' | 'preview' | 'split'>('source')
const modeIcons = { source: 'code', preview: 'eye', split: 'split-view' } as const
const source = useTemplateRef('source')
const preview = useTemplateRef('preview')
const errorNotice = useTemplateRef('errorNotice')
const tagField = useTemplateRef('tagField')
const mediaOptions = [{ value: 'text/markdown', label: 'Markdown' }, { value: 'text/html', label: 'HTML' }] as const
const tagInput = ref('')
const confirmCommit = ref(false)
const saveOptions = useTemplateRef('saveOptions')
const saveState = ref<'saved' | 'savedPending' | 'committed'>()
const contentPathEdited = ref(false)
const changed = computed(() => draftChanges(baseline.value, draft))
const dirtyTab = computed<Record<EditorTab, boolean>>(() => ({
  content: ! savedButUnavailable.value && changed.value.content,
  metadata: ! savedButUnavailable.value && (changed.value.metadata || !! tagInput.value.trim()),
  history: false,
}))
const dirty = computed(() => dirtyTab.value.content || dirtyTab.value.metadata)
const editing = computed(() => activeTab.value !== 'history')
const shouldCommit = computed(() => !! capabilities.value?.git && commitOnSave.value)
const saveDisabled = computed(() => loading.value || busy.value || movingContent.value || savedButUnavailable.value || conflict.value || (! isNew.value && (! original.value || ! dirty.value)))
const closeSaveOptions = (focus = false) => {
  if (saveOptions.value) saveOptions.value.open = false
  if (focus) saveOptions.value?.querySelector('summary')?.focus()
}
const requestSave = () => {
  if (! editing.value || saveDisabled.value) return
  if (shouldCommit.value && customCommitMessage.value) confirmCommit.value = true
  else void save(shouldCommit.value)
}
const syncDraft = (next: PostDraft) => {
  Object.assign(draft, next, { tags: [...next.tags] })
  baseline.value = { ...next, tags: [...next.tags] }
}

const load = async () => {
  loading.value = true
  error.value = undefined
  validation.value = {}
  try {
    if (! isNew.value) {
      const postId = id.value ?? snapshot.value?.manifest.posts.find(post => post.route.path === props.routePath)?.id
      if (! postId) {
        error.value = message('postNotFound')
        return
      }
      const current = await client.post(postId)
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
    saveState.value = undefined
    conflict.value = false
    latest.value = undefined
    tagInput.value = ''
    if (id.value) {
      const retained = publicationDrafts.get(id.value)
      if (retained) {
        publicationDrafts.delete(id.value)
        original.value = retained.original
        baseline.value = postDraft(retained.original)
        Object.assign(draft, retained.draft)
        tagInput.value = retained.tag
      }
    }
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
  const items = tabs.value
  let next: EditorTab
  if (event.key === 'Home') next = items[0]!
  else if (event.key === 'End') next = items[items.length - 1]!
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = items[(items.indexOf(current) + (event.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length]!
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

const afterSave = async (createdId?: string) => {
  syncDraft(draft)
  // Do not retry a write that succeeded, even if the follow-up read fails.
  try {
    await refresh()
    const postId = id.value ?? createdId
    const saved = snapshot.value?.manifest.posts.find(post => postId ? post.id === postId : post.route.path === draft.routePath)
    if (! saved) throw new Error(t('postNotFound'))
    if (id.value) {
      original.value = await client.post(saved.id)
      syncDraft(postDraft(original.value))
    }
    const path = original.value?.post.route.path ?? saved.route.path
    if (path !== props.routePath) {
      busy.value = false
      await router.replace(postLocation(path))
    }
  }
  catch (cause) {
    savedButUnavailable.value = true
    error.value = message('savedReloadFailed', {}, errorMessage(cause))
  }
}

const save = async (commit = false, summary?: string) => {
  confirmCommit.value = false
  if (saveDisabled.value) return
  addTag()
  validation.value = {}
  error.value = undefined
  const commitOptions = { commit, ...(summary === undefined ? {} : { message: summary }) }
  const command = isNew.value
    ? AdminCreatePost.safeParse({ ...createCommand(creationRevision.value, draft), ...commitOptions })
    : AdminUpdatePost.safeParse({ ...updateCommand(original.value!, draft), ...commitOptions })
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
    else result = await client.updatePost(original.value!.post.id, AdminUpdatePost.parse(command.data))
    saveState.value = result.gitCommit?.state === 'committed' ? 'committed' : capabilities.value?.git && result.changes.length ? 'savedPending' : 'saved'
    notice.value = message(saveState.value === 'committed' ? 'savedAndCommitted' : saveState.value)
    await afterSave(createdId)
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') {
      conflict.value = true
      error.value = message('conflict')
    }
    else if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      saveState.value = 'savedPending'
      await afterSave()
      error.value = message('commitFailed', {}, cause.message)
      notice.value = error.value
    }
    else if (cause instanceof ApiError && cause.code === 'git_dirty_paths') {
      error.value = message('saveCommitBlocked', {}, cause.message)
    }
    else if (cause instanceof ApiError && ['manifest_invalid', 'content_already_exists'].includes(cause.code)) {
      await revealMetadataError(describeError(cause))
    }
    else error.value = describeError(cause)
  }
  finally { busy.value = false }
}

const compareLatest = async () => {
  if (! id.value) return
  try { latest.value = await client.post(id.value) }
  catch (cause) { error.value = describeError(cause) }
}

const reload = async () => {
  if (busy.value || movingContent.value || (dirty.value && ! window.confirm(t('confirmReload')))) return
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
    const result = await client.removePost(original.value.post.id, { expectedManifestRevision: original.value.manifestRevision, commit: false })
    notice.value = message('removed', { path: result.retainedContentPath })
    busy.value = false
    await router.push('/')
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') conflict.value = true
    error.value = describeError(cause)
  }
  finally { busy.value = false }
}

const leave = (to: RouteLocationNormalized) => {
  if (busy.value || movingContent.value) return false
  if (! dirty.value) return true
  if (original.value && to.name === 'versions' && to.query.view === 'publish' && to.query.post === id.value) {
    publicationDrafts.set(original.value.post.id, { original: original.value, draft: { ...draft, tags: [...draft.tags] }, tag: tagInput.value })
    return true
  }
  return window.confirm(t('confirmDiscard'))
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty.value || busy.value || movingContent.value) event.preventDefault() }
const shortcuts = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (editing.value && ! confirmCommit.value) void save()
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
      <h1 :aria-describedby="dirty ? unsavedId : undefined">
        <span v-if="dirty" class="unsaved-dot" :title="t('unsaved')" aria-hidden="true"></span>{{ isNew ? t('newPost') : draft.title || t('editPost') }}
      </h1>
      <span :id="unsavedId" class="editor-sr-only" role="status">{{ dirty ? t('unsaved') : '' }}</span>
      <p class="muted" v-if="! isNew && original"><time :datetime="original.post.updatedAt">{{ t('updatedAt', { date: d(new Date(original.post.updatedAt), 'datetime') }) }}</time></p>
    </div>
    <div class="actions">
      <RouterLink v-if="id && capabilities?.publish && ! busy && ! movingContent" class="button"
        :to="{ name: 'versions', query: { view: 'publish', post: id } }">{{ t('reviewPublication') }}</RouterLink>
      <span v-if="editing && ! dirty && saveState" class="muted" role="status">
        <RouterLink v-if="saveState === 'savedPending'" to="/versions">{{ t('savedPending') }}</RouterLink>
        <template v-else>{{ t(saveState) }}</template>
      </span>
      <button v-if="editing && ! isNew && ! savedButUnavailable" :disabled="busy || movingContent || loading" @click="reload">{{ t('reloadArticle') }}</button>
      <div v-if="editing" class="actions save-actions">
        <button class="primary" :disabled="saveDisabled" @click="requestSave">{{ t(busy ? 'saving' : shouldCommit ? 'saveAndCommit' : isNew ? 'createPost' : 'save') }}</button>
        <details v-if="capabilities?.git" ref="saveOptions" class="save-options"
          @keydown.esc.stop.prevent="closeSaveOptions(true)"
          @focusout="event => { if (! (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) closeSaveOptions() }">
          <summary class="button">{{ t('saveOptions') }}</summary>
          <div class="save-options-panel">
            <p class="muted">{{ t('savePreferencesScope') }}</p>
            <label class="check-label"><input v-model="commitOnSave" type="checkbox" :disabled="busy" /> {{ t('commitOnSave') }}</label>
            <label class="check-label"><input v-model="customCommitMessage" type="checkbox" :disabled="busy" /> {{ t('customCommitMessage') }}</label>
            <button v-if="shouldCommit" :disabled="saveDisabled" @click="closeSaveOptions(true); save()">{{ t('saveOnly') }}</button>
          </div>
        </details>
      </div>
    </div>
  </div>
  <CommitDialog v-if="confirmCommit" :title="t('saveAndCommit')" custom @confirm="save(true, $event)" @cancel="confirmCommit = false" />
  <p v-if="loading" role="status">{{ t('loadingArticle') }}</p>
  <template v-else>
    <div v-if="error && editing" class="editor-error">
      <p ref="errorNotice" class="error" role="alert" tabindex="-1">{{ error() }}</p>
      <div class="actions" v-if="conflict">
        <button v-if="! isNew" @click="compareLatest">{{ t('compareLatest') }}</button>
        <button v-if="isNew" @click="refreshCreationRevision">{{ t('keepDraft') }}</button>
        <button v-else @click="reload">{{ t('discardAndReload') }}</button>
      </div>
      <RouterLink v-if="savedButUnavailable" to="/">{{ t('returnToPosts') }}</RouterLink>
      <div v-if="latest" class="fields">
        <h2>{{ t('latestOnDisk') }} <span aria-hidden="true">→</span> {{ t('yourDraft') }}</h2>
        <UnifiedDiff :label="t('content')" :before="latest.content.text" :after="draft.text" />
        <details class="draft-metadata-diff">
          <summary>{{ t('metadata') }}</summary>
          <UnifiedDiff :label="t('metadata')" :before="JSON.stringify({ ...postDraft(latest), text: undefined }, null, 2) + '\n'"
            :after="JSON.stringify({ ...draft, text: undefined }, null, 2) + '\n'" />
        </details>
      </div>
    </div>
    <form v-if="isNew ? creationRevision : original" class="editor" @submit.prevent="requestSave">
      <div class="section-tabs editor-tabs" role="tablist" :aria-label="t('editor')">
        <button v-for="tab in tabs" :id="tabId(tab)" :key="tab" type="button" role="tab" class="section-tab"
          :aria-selected="activeTab === tab" :aria-controls="panelId(tab)" :tabindex="activeTab === tab ? 0 : -1"
          :aria-describedby="dirtyTab[tab] ? unsavedId : undefined"
          :disabled="movingContent" @click="activeTab = tab" @keydown="navigateTabs($event, tab)">
          <span v-if="dirtyTab[tab]" class="unsaved-dot" :title="t('unsaved')" aria-hidden="true"></span>{{ t(tab) }}
        </button>
      </div>
      <section v-show="activeTab === 'metadata'" :id="panelId('metadata')" role="tabpanel" :aria-labelledby="tabId('metadata')" class="metadata">
        <fieldset class="metadata-fields" :aria-label="t('postMetadata')" :disabled="busy || movingContent || savedButUnavailable">
          <label>{{ t('title') }} <input v-model="draft.title" :placeholder="t('articleTitle')" /></label>
          <div class="tag-editor">
            <label for="tag-input">{{ t('tags') }}</label>
            <div v-if="draft.tags.length" class="tags">
              <span v-for="(tag, index) in draft.tags" :key="index" class="tag editable-tag">
                <span class="tag-label">{{ tag }}</span>
                <IconButton class="tag-remove" icon="x" :label="t('removeTag', { tag })" @click="removeTag(index)">
                  <span class="tag-remove-circle"><AppIcon name="x" /></span>
                </IconButton>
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
        <MoveContent v-if="id && activeTab === 'metadata'" v-model:moving="movingContent" :post-id="id" :source-path="draft.contentPath"
          :disabled="busy || dirty || conflict || savedButUnavailable" @moved="load" />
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
            <IconButton v-for="(icon, value) in modeIcons" :key="value" :icon="icon" :label="t(value)" :aria-pressed="mode === value" @click="mode = value" />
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
      <section v-if="id && capabilities?.git" v-show="activeTab === 'history'" :id="panelId('history')" role="tabpanel" :aria-labelledby="tabId('history')">
        <CommitHistory v-if="activeTab === 'history'" :post-id="id" />
      </section>
      <section v-if="! isNew && activeTab !== 'history'" class="remove-post" :aria-label="t('postRemoval')">
        <button type="button" class="danger-button" :disabled="busy || movingContent || savedButUnavailable || dirty || conflict" @click="remove">{{ t('removePost') }}</button>
        <p class="muted small">{{ t('retained') }}</p>
      </section>
    </form>
  </template>
</template>

<style scoped>
.back-link { display: inline-block; font-size: .85rem; margin-bottom: .4rem; }
.unsaved-dot { display: inline-block; inline-size: .45em; block-size: .45em; margin-inline-end: .45em; vertical-align: .12em; border-radius: 50%; background: var(--warning); }
.editor-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.editor { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
.editor-tabs .unsaved-dot { position: absolute; inset-block-start: -.225em; inset-inline-start: -.225em; margin: 0; }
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
.save-options { position: relative; }
.save-options summary::after { content: ''; width: .45rem; height: .45rem; border: solid currentColor; border-width: 0 1px 1px 0; transform: translateY(-.1rem) rotate(45deg); margin-inline-start: .6rem; }
.save-options summary::-webkit-details-marker { display: none; }
.save-options-panel { position: absolute; z-index: 2; inset-inline-end: 0; top: calc(100% + .25rem); width: min(19rem, calc(100vw - 2rem)); background: var(--surface); border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; box-shadow: 0 .3rem 1rem #0003; }
.save-options-panel button { margin-top: .4rem; }
.remove-post { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem; min-width: 0; padding: .75rem 0 0; border: 0; border-top: 1px solid var(--border); }
.full-width { grid-column: 1 / -1; }
.tag-editor { display: grid; gap: .5rem; }
.editable-tag { --remove-target: max(24px, 1.5rem); position: relative; padding-inline-end: calc(var(--remove-target) + .15rem); }
.tag-label { min-width: 0; }
.icon-button.tag-remove {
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
.tag-remove-circle {
  display: grid;
  place-items: center;
  block-size: 100%;
  aspect-ratio: 1;
  max-inline-size: 100%;
  border-radius: inherit;
}
.tag-remove:hover:not(:disabled) .tag-remove-circle { background: var(--accent-soft); }
.tag-remove:focus-visible { outline: none; }
.tag-remove:focus-visible .tag-remove-circle { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tag-input { flex-wrap: nowrap; max-width: 25rem; }
.tag-input input { flex: 1; }
.check-label { min-height: var(--control-height); flex-direction: row; align-items: center; gap: .5rem; cursor: pointer; }
.danger-button { color: var(--danger); }
.editor-error { border: 1px solid var(--border); padding: 1rem; margin-bottom: 1rem; display: grid; gap: .75rem; }
.draft-metadata-diff summary { cursor: pointer; }
.draft-metadata-diff[open] summary { margin-block-end: .5rem; }
@media (max-width: 750px) { .mode-split { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 600px) {
  .metadata-fields, .file-fields { grid-template-columns: minmax(0, 1fr); }
  .save-actions { position: relative; }
  .save-options { position: static; }
  .save-options-panel { inset-inline: 0 auto; }
}
</style>
