<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { AdminCreatePost, AdminUpdatePost } from '@albaz/schema'
import type { PostSnapshot, MutationResult } from '@albaz/admin-core/models'
import { ApiError, errorMessage } from '../api'
import { useAdmin } from '../context'
import { createCommand, draftChanged, emptyDraft, postDraft, updateCommand } from '../editor'
import type { PostDraft } from '../editor'
import ContentPreview from '../components/ContentPreview.vue'

const props = defineProps<{ id?: string }>()
const { client, snapshot, capabilities, refresh, notice } = useAdmin()
const router = useRouter()
const draft = reactive(emptyDraft())
const baseline = shallowRef<PostDraft>(emptyDraft())
const original = shallowRef<PostSnapshot>()
const creationRevision = ref('')
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const validation = ref<Record<string, string>>({})
const conflict = ref(false)
const latest = shallowRef<PostSnapshot>()
const savedButUnavailable = ref(false)
const mode = ref<'source' | 'preview' | 'split'>('source')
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
  error.value = ''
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
  catch (cause) { error.value = errorMessage(cause) }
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

const mutationNotice = (result: MutationResult) => result.gitCommit?.state === 'committed'
  ? 'Saved and committed to Git.'
  : 'Saved locally.'

const save = async () => {
  if (loading.value || busy.value || savedButUnavailable.value || conflict.value || (! isNew.value && ! dirty.value)) return
  if (! isNew.value && ! original.value) return
  addTag()
  validation.value = {}
  error.value = ''
  const command = isNew.value
    ? AdminCreatePost.safeParse({ ...createCommand(creationRevision.value, draft), ...commitOptions() })
    : AdminUpdatePost.safeParse({ ...updateCommand(original.value!, draft), ...commitOptions() })
  if (! command.success) {
    validation.value = Object.fromEntries(command.error.issues.map(issue => [issue.path.join('.'), issue.message]))
    error.value = 'Check the highlighted fields before saving.'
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
      error.value = 'Saved, but could not reload the current data: ' + errorMessage(cause)
    }
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') {
      conflict.value = true
      error.value = 'The article or manifest changed outside this editor. Your edits are preserved. Compare the latest version or reload it explicitly.'
    }
    else if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      savedButUnavailable.value = true
      error.value = 'The data was saved, but Git commit failed. ' + cause.message
      notice.value = 'Review the Git working tree before publishing.'
    }
    else error.value = errorMessage(cause)
  }
  finally { busy.value = false }
}

const compareLatest = async () => {
  if (! props.id) return
  try { latest.value = await client.post(props.id) }
  catch (cause) { error.value = errorMessage(cause) }
}

const reload = async () => {
  if (busy.value || (dirty.value && ! window.confirm('Discard unsaved changes and reload the latest version?'))) return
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
    error.value = ''
  }
  catch (cause) { error.value = errorMessage(cause) }
  finally { busy.value = false }
}

const remove = async () => {
  if (! original.value || busy.value || dirty.value || conflict.value || savedButUnavailable.value) return
  if (! window.confirm(`Remove "${original.value.post.title}" from the blog? The content file will be retained.`)) return
  busy.value = true
  error.value = ''
  try {
    const result = await client.removePost(original.value.post.id, { expectedManifestRevision: original.value.manifestRevision, ...commitOptions() })
    notice.value = `Removed article reference. Content retained at ${result.retainedContentPath}.`
    busy.value = false
    await router.push('/')
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') conflict.value = true
    if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      savedButUnavailable.value = true
      notice.value = 'Article reference removed, but Git commit failed. Review the Git working tree.'
    }
    error.value = errorMessage(cause)
  }
  finally { busy.value = false }
}

const leave = () => ! busy.value && (! dirty.value || window.confirm('Discard unsaved changes?'))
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

const fieldError = (...keys: string[]) => keys.map(key => validation.value[key]).find(Boolean)
</script>

<template>
  <div class="page-heading">
    <div>
      <RouterLink to="/" class="back-link">← Posts</RouterLink>
      <h1>{{ isNew ? 'New post' : draft.title || 'Edit post' }}</h1>
      <p class="muted" v-if="! isNew && original"><time :datetime="original.post.updatedAt">Updated {{ new Date(original.post.updatedAt).toLocaleString() }}</time></p>
    </div>
    <div class="actions">
      <span v-if="dirty" class="unsaved" role="status">Unsaved changes</span>
      <button v-if="! isNew && ! savedButUnavailable" :disabled="busy || loading" @click="reload">Reload</button>
      <button class="primary" :disabled="busy || loading || conflict || savedButUnavailable || (! isNew && (! original || ! dirty))" @click="save">{{ busy ? 'Saving…' : isNew ? 'Create post' : 'Save' }}</button>
    </div>
  </div>
  <p v-if="loading" role="status">Loading article…</p>
  <template v-else>
    <div v-if="error" class="editor-error">
      <p class="error" role="alert">{{ error }}</p>
      <div class="actions" v-if="conflict">
        <button v-if="! isNew" @click="compareLatest">Compare latest</button>
        <button v-if="isNew" @click="refreshCreationRevision">Keep draft and use latest manifest</button>
        <button v-else @click="reload">Discard draft and reload</button>
      </div>
      <RouterLink v-if="savedButUnavailable" to="/">Return to posts</RouterLink>
      <div v-if="latest" class="comparison">
        <div><h2>Your draft</h2><pre>{{ JSON.stringify({ ...draft, text: undefined }, null, 2) }}</pre><pre>{{ draft.text }}</pre></div>
        <div><h2>Latest on disk</h2><pre>{{ JSON.stringify({ ...postDraft(latest), text: undefined }, null, 2) }}</pre><pre>{{ latest.content.text }}</pre></div>
      </div>
    </div>
    <form v-if="isNew ? creationRevision : original" class="editor" @submit.prevent="save">
      <section class="body-editor">
        <div class="editor-toolbar">
          <div class="mode-switch" aria-label="Editor mode">
            <button type="button" v-for="value in (['source', 'preview', 'split'] as const)" :key="value" :aria-pressed="mode === value" @click="mode = value">{{ value[0].toUpperCase() + value.slice(1) }}</button>
          </div>
          <span class="muted media-label">{{ draft.mediaType }}</span>
        </div>
        <div class="editor-panes" :class="'mode-' + mode">
          <textarea v-if="mode !== 'preview'" v-model="draft.text" class="source" aria-label="Article content" spellcheck="false" placeholder="Write your article…" :disabled="busy || savedButUnavailable"></textarea>
          <ContentPreview v-if="mode !== 'source'" :text="draft.text" :media-type="draft.mediaType" />
        </div>
        <p class="muted editor-hint">{{ draft.text.length }} characters · Ctrl/Cmd+S to save</p>
      </section>
      <fieldset class="metadata fields" :disabled="busy || savedButUnavailable">
        <legend>Metadata</legend>
        <label>Title <input v-model="draft.title" placeholder="Article title" /></label>
        <label>Summary <textarea v-model="draft.summary" rows="3" placeholder="Short description"></textarea></label>
        <div class="tag-editor">
          <label for="tag-input">Tags</label>
          <div class="tags">
            <span v-for="(tag, index) in draft.tags" :key="index" class="tag">{{ tag }} <button type="button" class="tag-remove" :aria-label="'Remove tag ' + tag" @click="draft.tags.splice(index, 1)">×</button></span>
          </div>
          <div class="actions tag-input"><input id="tag-input" v-model="tagInput" placeholder="Add a tag" @keydown.enter.prevent="addTag" /><button type="button" :disabled="! tagInput.trim()" @click="addTag">Add</button></div>
        </div>
        <label>Route path <input v-model="draft.routePath" spellcheck="false" :aria-invalid="!! fieldError('routePath', 'patch.routePath')" placeholder="notes/hello" /><span class="error" v-if="fieldError('routePath', 'patch.routePath')">{{ fieldError('routePath', 'patch.routePath') }}</span><span class="muted">Public route, relative to /post.</span></label>
        <label>Media type <select v-model="draft.mediaType"><option value="text/markdown">Markdown</option><option value="text/html">HTML</option></select></label>
        <label>Content path <input v-model="draft.contentPath" :readonly="! isNew" spellcheck="false" :aria-invalid="!! fieldError('content.path')" @input="contentPathEdited = true" /><span class="error" v-if="fieldError('content.path')">{{ fieldError('content.path') }}</span><span class="muted">{{ isNew ? 'File path relative to the data directory.' : 'Existing file path. Moving files is a separate operation.' }}</span></label>
        <template v-if="capabilities?.git">
          <div class="section-divider"></div>
          <label class="check-label"><input type="checkbox" :checked="shouldCommit" @change="commit = ($event.target as HTMLInputElement).checked" /> Commit on save</label>
          <label v-if="shouldCommit">Commit message <input v-model="commitMessage" placeholder="Default message" /></label>
        </template>
        <template v-if="! isNew">
          <div class="section-divider"></div>
          <button type="button" class="danger-button" :disabled="dirty || conflict" @click="remove">Remove post</button>
          <p class="muted small">The article's content file is retained.</p>
        </template>
      </fieldset>
    </form>
  </template>
</template>

<style scoped>
.back-link { display: inline-block; font-size: .85rem; margin-bottom: .4rem; }
.unsaved { color: var(--warning); font-size: .85rem; }
.editor { display: grid; grid-template-columns: minmax(0, 1fr) 17rem; gap: 1.25rem; align-items: start; }
.body-editor { min-width: 0; }
.editor-toolbar { display: flex; justify-content: space-between; align-items: center; gap: .75rem; margin-bottom: .65rem; flex-wrap: wrap; }
.mode-switch { display: flex; gap: .25rem; flex-wrap: wrap; }
.mode-switch button[aria-pressed="true"] { border-color: var(--color-primary); color: var(--link); background: color-mix(in srgb, var(--color-primary) 12%, var(--input)); }
.media-label, .editor-hint, .small { font-size: .8rem; }
.editor-panes { display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
.mode-split { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.source { min-height: 28rem; height: max(50vh, 28rem); width: 100%; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9rem; line-height: 1.6; padding: 1rem; }
.editor-hint { margin-top: .5rem; }
.metadata { border: 1px solid var(--border); border-radius: .3rem; padding: 1rem; min-width: 0; }
.metadata legend { padding: 0 .4rem; font-weight: 600; }
.metadata input, .metadata select, .metadata textarea { font-size: .9rem; }
.tag-editor { display: grid; gap: .5rem; }
.tag-remove { min-height: 1.5rem; min-width: 1.5rem; border: 0; background: transparent; color: inherit; padding: 0 .2rem; margin-left: .2rem; }
.tag-input { flex-wrap: nowrap; }
.tag-input input { flex: 1; }
.check-label { flex-direction: row; align-items: center; gap: .5rem; }
.check-label input { width: 1rem; height: 1rem; }
.section-divider { border-top: 1px solid var(--border); }
.danger-button { color: var(--danger); }
.editor-error { border: 1px solid var(--border); padding: 1rem; margin-bottom: 1rem; display: grid; gap: .75rem; }
.comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.comparison pre { background: var(--input); padding: .5rem; margin-top: .5rem; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 1050px) { .mode-split { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 900px) { .editor { grid-template-columns: minmax(0, 1fr); } .metadata { grid-row: 1; } }
@media (max-width: 600px) { .comparison { grid-template-columns: minmax(0, 1fr); } }
</style>
