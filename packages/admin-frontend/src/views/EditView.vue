<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { AdminCreatePost, AdminImportPost, AdminUpdatePost, contentExtension, draftKey } from '@albaz/schema'
import type { PostSnapshot, MutationResult } from '@albaz/admin-core/models'
import { ApiError, errorMessage } from '../api'
import { useAdmin } from '../context'
import { postLocation } from '../post-route'
import { createCommand, draftChanges, emptyDraft, postDraft, restorePostDraft, updateCommand } from '../editor'
import type { PostDraft } from '../editor'
import { draftBase, draftConflicts, type ArticleDraft } from '../drafts'
import ContentPreview from '../components/ContentPreview.vue'
import AppSelect from '../components/AppSelect.vue'
import { useCommitFlow, versionChoices } from '../commit'
import { MANIFEST_PATH, type CommitVersions } from '@albaz/schema'
import SaveActions from '../components/SaveActions.vue'
import CommitDialog from '../components/CommitDialog.vue'
import CommitHistory from '../components/CommitHistory.vue'
import IconButton from '../components/IconButton.vue'
import MoveContent from '../components/MoveContent.vue'
import UnifiedDiff from '../components/UnifiedDiff.vue'
import MetadataDiff from '../components/MetadataDiff.vue'
import TagEditor from '@albaz/frontend-shared/TagEditor.vue'
import ContentDependencies from '../components/ContentDependencies.vue'
import PaneDivider from '../components/PaneDivider.vue'
import { usePaneSize } from '../pane-size'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ routePath?: string, importPath?: string }>()
const { t, d, n, locale, message, describeError } = useAdminI18n()
const { client, snapshot, capabilities, editorLayout, typstRenderer, drafts, refresh, notice, toast, toastTarget, customCommitMessage } = useAdmin()
const router = useRouter()
const draft = reactive(emptyDraft())
const baseline = shallowRef<PostDraft>(emptyDraft())
const original = shallowRef<PostSnapshot>()
const id = computed(() => original.value?.post.id)
const isNew = computed(() => props.routePath === undefined)
const importing = computed(() => props.importPath !== undefined)
const importRevision = ref('')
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
const mode = computed({ get: () => editorLayout.value ?? (importing.value ? 'preview' : 'source'),
  set: value => { editorLayout.value = value } })
const { size: sourceWidth, bounds: sourceBounds, remember: rememberSourceWidth } = usePaneSize('editor.splitWidth', 50, 25, 75)
const modeIcons = { source: 'code', preview: 'eye', split: 'split-view' } as const
const zoom = ref(100)
const zoomLabel = computed(() => n(zoom.value / 100, { style: 'percent' }))
const immersive = ref(false)
const bodyDialog = useTemplateRef('bodyDialog')
const immersiveToggle = useTemplateRef('immersiveToggle')
const source = useTemplateRef('source')
const preview = useTemplateRef('preview')
const errorNotice = useTemplateRef('errorNotice')
const mediaOptions = [{ value: 'text/markdown', label: 'Markdown' }, { value: 'text/html', label: 'HTML' }, { value: 'text/typst', label: 'Typst' }] as const
const tagInput = ref('')
const popularTags = computed(() => {
  const counts = new Map<string, number>()
  for (const post of snapshot.value?.manifest.posts ?? []) {
    for (const tag of new Set(post.tags)) if (tag.trim()) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, locale.value))
})
const saveActions = useTemplateRef('saveActions')
const immersiveSave = useTemplateRef('immersiveSave')
const moreActionsOpen = ref(false)
const moreActions = useTemplateRef('moreActions')
const moreActionsTrigger = useTemplateRef('moreActionsTrigger')
const moreActionsPanelId = `${editorId}-more-actions`
const retainedId = `${editorId}-retained`
const pendingCommit = shallowRef<Awaited<ReturnType<typeof client.pendingCommit>>>()
const assets = computed(() => new Map(pendingCommit.value?.assets?.map(asset => [asset.path, asset])))
const pendingItems = computed(() => [
  ...(pendingCommit.value?.files ?? []).map(file => ({
    label: file.path === MANIFEST_PATH ? t('postMetadata') : file.path, blocked: !! file.blocked,
    asset: assets.value.get(file.path)?.path, staging: file.staging,
  })),
  ...[...assets.value.values()].filter(asset => asset.shared).map(({ path, staging }) => ({ label: path, asset: path, shared: true, staging })),
])
const contentPathEdited = ref(false)
const confirmDiscard = ref(false)
const draftStatus = ref<'localDraftSaving' | 'localDraftSaved' | 'localDraftBackup' | 'localDraftTemporary' | 'sharedDraftConflict'>()
const sharedDraftConflict = ref(false)
const storageKey = computed(() => draftKey(id.value, props.importPath))
let base: ArticleDraft['base']
let draftCreatedAt: ArticleDraft['createdAt']
let draftRevision: string | null = null
let draftWrite = Promise.resolve(true)
let draftTimer: ReturnType<typeof setTimeout> | undefined
const changed = computed(() => draftChanges(baseline.value, draft))
const dirtyTab = computed<Record<EditorTab, boolean>>(() => ({
  content: ! savedButUnavailable.value && changed.value.content,
  metadata: ! savedButUnavailable.value && (changed.value.metadata || !! tagInput.value.trim()),
  history: false,
}))
const dirty = computed(() => dirtyTab.value.content || dirtyTab.value.metadata)
const draftFeedback = computed(() => dirty.value && draftStatus.value ? t(draftStatus.value) : '')
const editing = computed(() => activeTab.value !== 'history')
const commitOnly = computed(() => !! capabilities.value?.git && ! dirty.value && !! pendingCommit.value?.files.length)
const choices = computed(() => versionChoices((pendingCommit.value?.files ?? []).map(file => ({
  path: file.path, label: file.path === MANIFEST_PATH ? t('postMetadata') : undefined,
  staging: file.staging && (file.path === MANIFEST_PATH ? dirty.value : dirtyTab.value.content && file.path === original.value?.post.content.path)
    ? { state: 'partial' } : file.staging,
}))))
const localSaveVerb = computed(() => importing.value ? 'importPost' : isNew.value ? 'createPost' : 'save')
const actionDisabled = computed(() => loading.value || busy.value || movingContent.value || savedButUnavailable.value || conflict.value || sharedDraftConflict.value)
const saveDisabled = computed(() => actionDisabled.value || (isNew.value ? ! creationRevision.value : ! original.value || ! dirty.value))
const primaryDisabled = computed(() => commitOnly.value ? actionDisabled.value : saveDisabled.value)
const removeDisabled = computed(() => actionDisabled.value || dirty.value)
const closeMoreActions = (focus = false) => {
  moreActionsOpen.value = false
  if (focus) moreActionsTrigger.value?.$el.focus()
}
// A label click can blur the trigger before the browser focuses and toggles its checkbox.
const closePopoversFromOutside = (event: Event) => {
  const path = event.composedPath()
  if (moreActionsOpen.value && moreActions.value && ! path.includes(moreActions.value)) closeMoreActions()
}
watch(editing, current => { if (! current) closeMoreActions() })
const checkCommit = () => {
  if (! commitOnly.value) return true
  if (! pendingCommit.value?.branch) error.value = message('checkoutBranch')
  else if (pendingCommit.value.files.some(file => file.blocked)) error.value = message('articleCommitBlocked')
  else return true
  return false
}
const exitImmersive = (restoreFocus = true) => {
  if (! immersive.value || ! bodyDialog.value) return
  bodyDialog.value.close()
  bodyDialog.value.open = true
  toastTarget.value = undefined
  immersive.value = false
  if (restoreFocus) void nextTick(() => immersiveToggle.value?.$el.focus({ preventScroll: true }))
}
const toggleImmersive = () => {
  if (immersive.value) return exitImmersive()
  const dialog = bodyDialog.value!
  // Promote the inline editor in place, keeping its textarea and preview mounted.
  dialog.close()
  dialog.showModal()
  toastTarget.value = dialog
  immersive.value = true
  void nextTick(() => (source.value ?? immersiveToggle.value?.$el)?.focus({ preventScroll: true }))
}
watch(error, failure => {
  if (failure && immersive.value) {
    exitImmersive(false)
    void nextTick(() => errorNotice.value?.focus())
  }
})
const syncDraft = (next: PostDraft) => {
  Object.assign(draft, next, { tags: [...next.tags], dependencies: next.dependencies, typstPackages: next.typstPackages })
  baseline.value = { ...next, tags: [...next.tags] }
}

const refreshPendingCommit = async () => {
  pendingCommit.value = undefined
  if (! id.value || ! capabilities.value?.git) return
  try { pendingCommit.value = await client.pendingCommit(id.value) }
  catch (cause) { error.value = describeError(cause) }
}

const { run, committing, activeFile, confirmingFile, requestFile, confirmFile } = useCommitFlow(busy, error, refreshPendingCommit)
const commitAsset = (path: string) => {
  const asset = assets.value.get(path)
  if (! asset || ! id.value || ! pendingCommit.value?.branch || actionDisabled.value) return
  requestFile({ type: 'asset', path, post: id.value }, asset.revision, asset.staging)
}
const commitSaved = (message?: string, versions?: CommitVersions) => {
  const plan = pendingCommit.value
  if (! id.value || ! plan || ! commitOnly.value || actionDisabled.value || ! checkCommit()) return
  void run({ type: 'post', id: id.value }, plan.revision, message, versions)
}

const load = async (discard = false) => {
  loading.value = true
  error.value = undefined
  validation.value = {}
  try {
    if (discard) {
      try { await clearDraft() }
      catch (cause) {
        if (cause instanceof ApiError && cause.code === 'draft_conflict') sharedDraftConflict.value = true
        throw cause
      }
    }
    creationRevision.value = ''
    if (! isNew.value) {
      const postId = id.value ?? snapshot.value?.manifest.posts.find(post => post.route.path === props.routePath)?.id
      if (! postId) {
        error.value = message('postNotFound')
        return
      }
      const current = await client.post(postId)
      original.value = current
      base = draftBase(current)
      syncDraft(postDraft(current))
    }
    else if (props.importPath !== undefined) {
      const file = await client.previewImport(props.importPath)
      importRevision.value = file.revision
      creationRevision.value = file.manifestRevision
      const name = file.path.split('/').at(-1)!
      syncDraft({ ...emptyDraft(), title: name.replace(/\.[^.]+$/, ''), routePath: file.path,
        contentPath: file.path, mediaType: file.mediaType, text: file.text })
    }
    else {
      const current = await client.snapshot()
      snapshot.value = current
      creationRevision.value = current.revision
      syncDraft(emptyDraft())
    }
    savedButUnavailable.value = false
    conflict.value = false
    latest.value = undefined
    tagInput.value = ''
    contentPathEdited.value = false
    const stored = await drafts.load(storageKey.value)
    const retained = stored.value
    draftRevision = stored.revision
    draftCreatedAt = retained?.createdAt
    sharedDraftConflict.value = !! stored.conflict
    draftStatus.value = stored.conflict ? 'sharedDraftConflict' : undefined
    if (retained) {
      Object.assign(draft, retained.draft, { dependencies: retained.draft.dependencies, typstPackages: retained.draft.typstPackages })
      if (importing.value) draft.text = baseline.value.text
      tagInput.value = retained.tag
      contentPathEdited.value = retained.contentPathEdited
      if (dirty.value && original.value && draftConflicts(retained.base, original.value)) {
        base = retained.base
        conflict.value = true
        error.value = message('conflict')
      }
      if (dirty.value) draftStatus.value = stored.conflict ? 'sharedDraftConflict' : stored.offline ? 'localDraftBackup' : 'localDraftSaved'
      else if (! stored.conflict && ! stored.offline) await clearDraft()
    }
    await refreshPendingCommit()
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const stopDraftTimer = () => {
  clearTimeout(draftTimer)
  draftTimer = undefined
}

const clearDraft = async () => {
  stopDraftTimer()
  await draftWrite
  const key = storageKey.value
  if (! sharedDraftConflict.value && draftRevision !== null) {
    draftRevision = await drafts.write(key, { expected: draftRevision, value: null })
  }
  drafts.clearLocal(key)
  draftStatus.value = undefined
}

const draftValue = (): ArticleDraft => ({
  draft: { ...draft, tags: [...draft.tags], text: importing.value ? '' : draft.text },
  tag: tagInput.value, contentPathEdited: contentPathEdited.value, base, createdAt: draftCreatedAt,
})

const persistDraft = () => {
  stopDraftTimer()
  const key = storageKey.value
  const value = dirty.value ? draftValue() : null
  if (! value && ! draftStatus.value) return draftWrite
  draftWrite = draftWrite.then(async () => {
    const input = { expected: draftRevision, value }
    if (! sharedDraftConflict.value) {
      try {
        if (value || draftRevision !== null) draftRevision = await drafts.write(key, input)
        else drafts.clearLocal(key)
        if (! draftTimer) draftStatus.value = value ? 'localDraftSaved' : undefined
        return true
      }
      catch (cause) {
        if (cause instanceof ApiError && cause.code === 'draft_conflict') sharedDraftConflict.value = true
      }
    }
    const backedUp = drafts.stash(key, input)
    draftStatus.value = sharedDraftConflict.value ? 'sharedDraftConflict' : backedUp ? 'localDraftBackup' : 'localDraftTemporary'
    return false
  })
  return draftWrite
}

const restoreDraft = async (historical: Pick<PostSnapshot, 'post' | 'content'>) => {
  if (! original.value || actionDisabled.value) return
  const restored = restorePostDraft(baseline.value, historical)
  Object.assign(draft, restored, { dependencies: restored.dependencies, typstPackages: restored.typstPackages })
  tagInput.value = ''
  error.value = undefined
  validation.value = {}
  activeTab.value = changed.value.content || ! changed.value.metadata ? 'content' : 'metadata'
  await nextTick()
  await persistDraft()
  document.getElementById(tabId(activeTab.value))?.focus()
  toast.value = message(dirty.value ? 'historicalDraftReady' : 'historicalDraftUnchanged')
}

watch(() => [draft.routePath, draft.mediaType] as const, ([routePath, mediaType]) => {
  if (mediaType !== 'text/typst') draft.typstPackages = undefined
  if (isNew.value && ! importing.value && ! contentPathEdited.value) {
    const extension = contentExtension[mediaType]
    draft.contentPath = routePath ? routePath.endsWith(extension) ? routePath : routePath + extension : ''
  }
})

watch([draft, tagInput, contentPathEdited], () => {
  // Explicit saves flush the draft themselves and own cleanup when applying the saved baseline.
  if (loading.value || busy.value || (! original.value && ! creationRevision.value)) return
  if (! dirty.value) { void persistDraft(); return }
  draftStatus.value = 'localDraftSaving'
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => { void persistDraft() }, 250)
})

const addTag = (tag: string) => {
  const trimmed = tag.trim()
  const existing = [...draft.tags, ...popularTags.value]
  const value = ! trimmed || existing.includes(trimmed) ? trimmed
    : existing.find(label => label.toLocaleLowerCase(locale.value) === trimmed.toLocaleLowerCase(locale.value)) ?? trimmed
  if (value && ! draft.tags.includes(value)) draft.tags.push(value)
  tagInput.value = ''
}

const addPreviewDependency = (path: string) => {
  if (busy.value || savedButUnavailable.value || draft.dependencies?.some(entry => entry.path === path)) return
  draft.dependencies = [...draft.dependencies ?? [], { path, source: 'manual' }]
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

const afterSave = async (createdId?: string, commitFailure?: UiMessage) => {
  stopDraftTimer()
  await draftWrite
  syncDraft(draft)
  try { await clearDraft() }
  catch { toast.value = message('savedDraftRetained') }
  // Do not retry a write that succeeded, even if the follow-up read fails.
  try {
    await refresh()
    const postId = id.value ?? createdId
    const saved = snapshot.value?.manifest.posts.find(post => postId ? post.id === postId : post.route.path === draft.routePath)
    if (! saved) throw new Error(t('postNotFound'))
    if (id.value) {
      original.value = await client.post(saved.id)
      base = draftBase(original.value)
      syncDraft(postDraft(original.value))
    }
    const path = original.value?.post.route.path ?? saved.route.path
    if (path !== props.routePath) {
      busy.value = false
      await router.replace(postLocation(path))
      // A new editor replaces this one, so keep a failed commit visible there.
      if (commitFailure) notice.value = commitFailure
    }
    else {
      await refreshPendingCommit()
      if (commitFailure) error.value = commitFailure
    }
  }
  catch (cause) {
    savedButUnavailable.value = true
    const reloadFailure = message('savedReloadFailed', {}, errorMessage(cause))
    error.value = commitFailure ? () => `${commitFailure()}\n${reloadFailure()}` : reloadFailure
  }
}

const save = async (commit = false, summary?: string, versions?: CommitVersions) => {
  if (saveDisabled.value) return
  addTag(tagInput.value)
  validation.value = {}
  error.value = undefined
  const reviewSaved = commit && id.value && pendingCommit.value?.files.some(file => file.staging) ? pendingCommit.value : undefined
  const commitOptions = reviewSaved ? { commit: false } : { commit, ...(summary === undefined ? {} : { message: summary }) }
  const command = props.importPath !== undefined
    ? AdminImportPost.safeParse({ expectedManifestRevision: creationRevision.value, expectedContentRevision: importRevision.value,
      contentPath: props.importPath, routePath: draft.routePath, title: draft.title, summary: draft.summary, tags: draft.tags,
      dependencies: draft.dependencies, typstPackages: draft.typstPackages, ...commitOptions })
    : isNew.value
    ? AdminCreatePost.safeParse({ ...createCommand(creationRevision.value, draft), createdAt: draftCreatedAt, ...commitOptions })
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
  toast.value = undefined
  try {
    if (! await persistDraft()) return
    if (reviewSaved && id.value && (await client.pendingCommit(id.value)).revision !== reviewSaved.revision) {
      await refreshPendingCommit()
      error.value = message('pendingChanged')
      return
    }
    let result: MutationResult
    let createdId: string | undefined
    if (isNew.value) {
      const created = importing.value
        ? await client.importPost(AdminImportPost.parse(command.data))
        : await client.createPost(AdminCreatePost.parse(command.data))
      createdId = created.id
      result = created
    }
    else result = await client.updatePost(original.value!.post.id, AdminUpdatePost.parse(command.data))
    if (reviewSaved && id.value) {
      try {
        const plan = await client.pendingCommit(id.value)
        const selected = versions?.filter(choice => plan.files.some(file => file.path === choice.path && file.staging?.state === 'partial'))
        const previous = new Map(reviewSaved.files.map(file => [file.path, file]))
        const written = new Set(result.changes.map(change => change.path))
        const changed = plan.files.some(file => {
          const old = previous.get(file.path)
          return file.blocked || old?.staging?.revision !== file.staging?.revision
            || (! written.has(file.path) && (! old || file.revision !== old.revision))
            || (file.staging?.state === 'partial' && ! selected?.some(choice => choice.path === file.path))
        })
        if (changed || plan.branch !== reviewSaved.branch || ! plan.files.length) {
          await afterSave(undefined, message('pendingChanged'))
          return
        }
        result.gitCommit = await client.commitPending({ type: 'post', id: id.value }, { expectedRevision: plan.revision, message: summary, versions: selected })
      }
      catch (cause) {
        await afterSave(undefined, message('commitFailed', {}, errorMessage(cause)))
        return
      }
    }
    toast.value = message(result.gitCommit?.state === 'committed' ? 'savedAndCommitted' : 'saved')
    await afterSave(createdId)
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') {
      conflict.value = true
      error.value = message(importing.value ? 'importConflict' : 'conflict')
    }
    else if (cause instanceof ApiError && cause.code === 'git_commit_failed') {
      await afterSave(undefined, message('commitFailed', {}, cause.message))
    }
    else if (cause instanceof ApiError && cause.code === 'git_dirty_paths') {
      error.value = message('saveCommitBlocked', {}, cause.message)
    }
    else if (cause instanceof ApiError && ['manifest_invalid', 'content_already_exists'].includes(cause.code)) {
      if (importing.value && cause.code === 'manifest_invalid' && Array.isArray(cause.details?.issues)
        && cause.details.issues.some(issue => typeof issue.path === 'string' && issue.path.endsWith('.route.path'))) {
        validation.value.routePath = message('importRouteConflict')
        await revealMetadataError(message('checkFields'))
        return
      }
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
  if (busy.value || movingContent.value) return
  if (dirty.value || sharedDraftConflict.value) {
    confirmDiscard.value = true
    return
  }
  await load()
}

const discardDraft = async () => {
  confirmDiscard.value = false
  await load(true)
}

const refreshCreationRevision = async () => {
  if (! isNew.value || busy.value) return
  busy.value = true
  try {
    if (props.importPath !== undefined) {
      const file = await client.previewImport(props.importPath)
      importRevision.value = file.revision
      creationRevision.value = file.manifestRevision
      draft.text = file.text
      baseline.value = { ...baseline.value, text: file.text }
    }
    else {
      const current = await client.snapshot()
      snapshot.value = current
      creationRevision.value = current.revision
    }
    conflict.value = false
    error.value = undefined
  }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}

const remove = async () => {
  if (! original.value || removeDisabled.value) return
  closeMoreActions(true)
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

const leave = async () => {
  if (busy.value || movingContent.value) return false
  if (draftTimer) await persistDraft()
  else await draftWrite
  return true
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
const beforeUnload = (event: BeforeUnloadEvent) => {
  const backedUp = ! dirty.value || draftStatus.value === 'localDraftSaved'
    || drafts.stash(storageKey.value, { expected: draftRevision, value: draftValue() })
  if (busy.value || movingContent.value || ! backedUp) event.preventDefault()
}
const shortcuts = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (editing.value && ! confirmingFile.value && ! saveActions.value?.confirming && ! immersiveSave.value?.confirming) void save()
  }
}
onMounted(() => {
  void load()
  window.addEventListener('beforeunload', beforeUnload)
  window.addEventListener('keydown', shortcuts)
  document.addEventListener('pointerdown', closePopoversFromOutside)
  document.addEventListener('focusin', closePopoversFromOutside)
})
onBeforeUnmount(() => {
  if (immersive.value) toastTarget.value = undefined
  if (draftTimer) void persistDraft()
  window.removeEventListener('beforeunload', beforeUnload)
  window.removeEventListener('keydown', shortcuts)
  document.removeEventListener('pointerdown', closePopoversFromOutside)
  document.removeEventListener('focusin', closePopoversFromOutside)
})

const fieldError = (...keys: string[]) => keys.map(key => validation.value[key]).find(Boolean)?.()
const draftMetadata = ({ title, summary, tags, routePath, contentPath, mediaType, dependencies, typstPackages }: PostDraft) => ({
  title, summary, tags, route: { path: routePath }, content: { path: contentPath, mediaType, dependencies,
    ...(typstPackages?.length ? { typst: { packages: typstPackages } } : {}) },
})
</script>

<template>
  <div class="page-heading">
    <div>
      <RouterLink to="/" class="back-link">{{ t('backToPosts') }}</RouterLink>
      <h1 :aria-describedby="dirty ? unsavedId : undefined">
        <span v-if="dirty" class="unsaved-dot" :title="[t('unsaved'), draftFeedback].filter(Boolean).join(' · ')" aria-hidden="true"></span>{{ importing ? t('importPost') : isNew ? t('newPost') : draft.title || t('editPost') }}
      </h1>
      <span :id="unsavedId" class="editor-sr-only">{{ dirty ? t('unsaved') : '' }}</span>
      <p v-if="original" class="muted"><time :datetime="original.post.updatedAt">{{ t('updatedAt', { date: d(new Date(original.post.updatedAt), 'datetime') }) }}</time></p>
      <p role="status" :class="sharedDraftConflict || (dirty && ['localDraftTemporary', 'localDraftBackup'].includes(draftStatus ?? '')) ? 'draft-status' : 'editor-sr-only'">{{ sharedDraftConflict ? t('sharedDraftConflict') : draftFeedback }}</p>
    </div>
    <div class="actions">
      <IconButton v-if="editing && ! savedButUnavailable && (dirty || sharedDraftConflict || ! isNew)" :icon="dirty || sharedDraftConflict ? 'x' : 'sync'"
        :label="t(dirty || sharedDraftConflict ? 'discardDraft' : 'reloadArticle')" :class="{ 'discard-action': dirty || sharedDraftConflict }"
        :disabled="busy || movingContent || loading || (! isNew && ! original)" @click="reload" />
      <RouterLink v-if="id && capabilities?.publish" class="button" :aria-disabled="busy || movingContent || undefined"
        :to="{ name: 'versions', query: { view: 'publish', post: id } }"
        @click="(busy || movingContent) && $event.preventDefault()">{{ t('reviewPostPublication') }}</RouterLink>
      <div v-if="editing" class="actions editor-save-actions">
        <SaveActions ref="saveActions" :pending="pendingItems" :verb="localSaveVerb" :busy="busy && ! activeFile" :committing="committing && ! activeFile" :disabled="primaryDisabled"
          :asset-disabled="actionDisabled || ! pendingCommit?.branch" @asset="commitAsset"
          :commit-only="commitOnly" :choices="choices" :check-commit="checkCommit" @save="save" @commit="commitSaved" />
        <div v-if="id" ref="moreActions" class="more-actions"
          @keydown.esc="event => { if (moreActionsOpen) { event.stopPropagation(); event.preventDefault(); closeMoreActions(true) } }">
          <IconButton ref="moreActionsTrigger" class="more-actions-trigger" icon="ellipsis" :label="t('moreActions')"
            :aria-expanded="moreActionsOpen" :aria-controls="moreActionsPanelId" @click="moreActionsOpen = ! moreActionsOpen" />
          <div v-show="moreActionsOpen" :id="moreActionsPanelId" class="more-actions-panel">
            <button type="button" class="danger-button" :disabled="removeDisabled" :aria-describedby="retainedId" @click="remove">{{ t('removePost') }}</button>
            <p :id="retainedId" class="muted small">{{ t('retained') }}</p>
          </div>
        </div>
      </div>
    </div>
  </div>
  <CommitDialog v-if="confirmingFile" :title="t('commitFile')" :custom="customCommitMessage" :choices="confirmingFile.choices" @confirm="confirmFile" @cancel="confirmingFile = undefined">
    <code v-if="! confirmingFile.choices?.length">{{ confirmingFile.scope.path }}</code>
  </CommitDialog>
  <CommitDialog v-if="confirmDiscard" :title="t('discardDraft')" :custom="false" @confirm="discardDraft" @cancel="confirmDiscard = false">
    <p>{{ t('confirmDraftDiscard') }}</p>
  </CommitDialog>
  <p v-if="loading" role="status">{{ t('loadingArticle') }}</p>
  <template v-else>
    <div v-if="error && editing" class="editor-error">
      <p ref="errorNotice" class="error" role="alert" tabindex="-1">{{ error() }}</p>
      <div class="actions" v-if="conflict">
        <button v-if="! isNew" @click="compareLatest">{{ t('compareLatest') }}</button>
          <button v-if="isNew" @click="refreshCreationRevision">{{ t(importing ? 'reloadImport' : 'keepDraft') }}</button>
        <button v-else @click="reload">{{ t('discardAndReload') }}</button>
      </div>
      <RouterLink v-if="savedButUnavailable" to="/">{{ t('returnToPosts') }}</RouterLink>
      <div v-if="latest" class="fields">
        <h2>{{ t('latestOnDisk') }} <span aria-hidden="true">→</span> {{ t('yourDraft') }}</h2>
        <UnifiedDiff :label="t('content')" :before="latest.content.text" :after="draft.text" />
        <MetadataDiff :before="draftMetadata(postDraft(latest))" :after="draftMetadata(draft)" />
      </div>
    </div>
    <form v-if="isNew ? creationRevision : original" class="editor" @submit.prevent="! commitOnly && saveActions?.request()">
      <div class="section-tabs editor-tabs" role="tablist" :aria-label="t('editor')">
        <button v-for="tab in tabs" :id="tabId(tab)" :key="tab" type="button" role="tab" class="section-tab"
          :aria-selected="activeTab === tab" :aria-controls="panelId(tab)" :tabindex="activeTab === tab ? 0 : -1"
          :aria-describedby="dirtyTab[tab] ? unsavedId : undefined"
          :disabled="movingContent" @click="activeTab = tab" @keydown="navigateTabs($event, tab)">
          <span v-if="dirtyTab[tab]" class="unsaved-dot unsaved-dot-corner" :title="t('unsaved')" aria-hidden="true"></span>{{ t(tab) }}
        </button>
      </div>
      <section v-show="activeTab === 'metadata'" :id="panelId('metadata')" role="tabpanel" :aria-labelledby="tabId('metadata')" class="metadata">
        <fieldset class="metadata-fields" :aria-label="t('postMetadata')" :disabled="busy || movingContent || savedButUnavailable">
          <label>{{ t('title') }} <input v-model="draft.title" :placeholder="t('articleTitle')" /></label>
          <TagEditor v-model:query="tagInput" :tags="draft.tags" :choices="popularTags" :locale="locale" allow-new
            :labels="{ tags: t('tags'), placeholder: t('addTag'), remove: tag => t('removeTag', { tag }), create: tag => t('createTag', { tag }), suggestions: t('editTagSuggestions') }"
            @add="addTag" @remove="draft.tags.splice($event, 1)" />
          <label class="full-width">{{ t('summary') }} <textarea v-model="draft.summary" rows="2" :placeholder="t('summaryPlaceholder')"></textarea></label>
          <div class="file-fields full-width">
            <label>
              {{ t('routePath') }}
              <input v-model="draft.routePath" spellcheck="false" :aria-invalid="!! fieldError('routePath', 'patch.routePath')" :aria-describedby="fieldError('routePath', 'patch.routePath') ? 'route-path-error route-path-help' : 'route-path-help'" placeholder="notes/hello" />
              <span v-if="fieldError('routePath', 'patch.routePath')" id="route-path-error" class="error">{{ fieldError('routePath', 'patch.routePath') }}</span>
              <span id="route-path-help" class="muted">{{ t('routeHelp') }}</span>
            </label>
            <label v-if="isNew && ! importing">
              {{ t('contentPath') }}
              <input v-model="draft.contentPath" spellcheck="false" :aria-invalid="!! fieldError('content.path')" :aria-describedby="fieldError('content.path') ? 'content-path-error content-path-help' : 'content-path-help'" @input="contentPathEdited = true" />
              <span v-if="fieldError('content.path')" id="content-path-error" class="error">{{ fieldError('content.path') }}</span>
              <span id="content-path-help" class="muted">{{ t('contentPathHelp') }}</span>
            </label>
            <div v-else class="content-path-field">
              <label :for="`${editorId}-content-path`">{{ t('contentPath') }}</label>
              <div class="content-path-control">
                <input :id="`${editorId}-content-path`" class="readonly-path" :value="draft.contentPath" disabled />
                <MoveContent v-if="id && activeTab === 'metadata'" v-model:moving="movingContent" :post-id="id" :source-path="draft.contentPath"
                  :disabled="busy || dirty || conflict || savedButUnavailable" @moved="load" />
              </div>
            </div>
            <dl v-if="importing" class="file-path">
              <dt>{{ t('mediaType') }}</dt>
              <dd>{{ mediaOptions.find(option => option.value === draft.mediaType)?.label }}</dd>
            </dl>
            <AppSelect v-else v-model="draft.mediaType" :label="t('mediaType')" :options="mediaOptions" :disabled="busy || savedButUnavailable" />
          </div>
          <ContentDependencies v-model="draft.dependencies" v-model:packages="draft.typstPackages" class="full-width" :path="draft.contentPath" :media-type="draft.mediaType" :active="activeTab === 'metadata'"
            :pending-assets="assets" :committing="activeFile" :commit-disabled="actionDisabled || ! pendingCommit?.branch" @commit="commitAsset"
            :text="draft.text" :disabled="busy || movingContent || savedButUnavailable" :post-id="id"
            :saved-paths="baseline.dependencies?.map(entry => entry.path)" :saved-revision="original?.manifestRevision" />
        </fieldset>
      </section>
      <dialog v-show="activeTab === 'content'" :id="panelId('content')" ref="bodyDialog" open class="body-editor"
        :role="immersive ? undefined : 'tabpanel'" :aria-labelledby="immersive ? undefined : tabId('content')"
        :aria-label="immersive ? t('immersiveEditor') : undefined" @cancel.prevent="exitImmersive()">
        <div v-if="draft.routePath || draft.tags.length" class="metadata-overview" role="group" :aria-label="t('postSummary')">
          <code v-if="draft.routePath" class="muted">/{{ draft.routePath }}</code>
          <span v-if="draft.tags.length" class="tags">
            <span v-for="(tag, index) in draft.tags" :key="index" class="tag">{{ tag }}</span>
          </span>
        </div>
        <div class="editor-toolbar">
          <div class="actions">
            <div class="button-group" role="group" :aria-label="t('editorMode')">
              <IconButton v-for="(icon, value) in modeIcons" :key="value" :icon="icon" :label="t(value)" :aria-pressed="mode === value" @click="mode = value" />
            </div>
            <div class="button-group editor-zoom" role="group" :aria-label="t('editorZoom')">
              <IconButton icon="minus" :label="t('zoomOut')" :disabled="zoom <= 50" @click="zoom -= 10" />
              <button type="button" :aria-label="t('resetZoom', { zoom: zoomLabel })" :title="t('resetZoom', { zoom: zoomLabel })" @click="zoom = 100">{{ zoomLabel }}</button>
              <IconButton icon="plus" :label="t('zoomIn')" :disabled="zoom >= 200" @click="zoom += 10" />
            </div>
          </div>
          <div class="actions body-actions">
            <AppSelect v-if="draft.mediaType === 'text/typst' && mode !== 'source'" v-model="typstRenderer" :label="t('typstPreviewRenderer')" hide-label
              :options="[{ value: 'html', label: t('typstPreviewHtml') }, { value: 'svg', label: t('typstPreviewSvg') }]" />
            <span class="muted media-label">{{ draft.mediaType }}</span>
            <SaveActions v-if="immersive" ref="immersiveSave" compact :verb="localSaveVerb" :busy="busy" :committing="committing"
              :disabled="primaryDisabled" :commit-only="commitOnly" :choices="choices" :check-commit="checkCommit" @save="save" @commit="commitSaved" />
            <IconButton ref="immersiveToggle" :icon="immersive ? 'collapse' : 'expand'"
              :label="t(immersive ? 'exitImmersive' : 'enterImmersive')" @click="toggleImmersive" />
          </div>
        </div>
        <div class="editor-panes" :class="'mode-' + mode" :style="{ '--editor-zoom': zoom / 100, '--source-width': `${sourceWidth}fr`, '--preview-width': `${100 - sourceWidth}fr` }">
          <textarea v-if="mode !== 'preview'" :id="`${editorId}-source`" ref="source" v-model="draft.text" class="source" :aria-label="t('articleContent')" spellcheck="false" :placeholder="t('bodyPlaceholder')" :disabled="savedButUnavailable" :readonly="importing || busy" @scroll.passive="syncScroll(source, preview?.getScroller())"></textarea>
          <PaneDivider v-if="mode === 'split'" v-model="sourceWidth" v-bind="sourceBounds" class="editor-resize" unit="%"
            :controls="`${editorId}-source`" :label="t('resizeEditorSplit')" @settled="rememberSourceWidth" />
          <ContentPreview v-if="mode !== 'source' && (! importing || activeTab === 'content')" ref="preview" :text="draft.text" :media-type="draft.mediaType" :content-path="draft.contentPath" :typst-renderer="typstRenderer"
            :dependencies="draft.dependencies" :typst-packages="draft.typstPackages" :can-add-dependencies="! busy && ! savedButUnavailable" :zoom="zoom / 100"
            @add-dependency="addPreviewDependency" @scroll="syncScroll($event, source)" @ready="syncScroll(source, preview?.getScroller())" />
        </div>
        <div class="editor-hint muted">
          <span>{{ t('editorHint', { count: n(draft.text.length) }, draft.text.length) }}</span>
          <span v-if="mode !== 'source'">{{ t('previewHint') }}</span>
        </div>
      </dialog>
      <section v-if="id && capabilities?.git" v-show="activeTab === 'history'" :id="panelId('history')" role="tabpanel" :aria-labelledby="tabId('history')">
        <CommitHistory v-if="activeTab === 'history'" :post-id="id" :draft-dirty="dirty" :restore-disabled="actionDisabled" @restore="restoreDraft" />
      </section>
    </form>
  </template>
</template>

<style scoped>
.back-link { display: inline-block; font-size: .85rem; margin-bottom: .4rem; }
.editor-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.draft-status { font-size: .85rem; color: var(--warning); }
.editor { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
.body-editor { position: static; min-width: 0; max-inline-size: none; inline-size: 100%; padding: 0; border: 0; background: transparent; color: inherit; }
.body-editor:modal {
  position: fixed; inset: 0; display: flex; flex-direction: column;
  max-block-size: none; block-size: 100%; margin: 0; padding: clamp(.75rem, 2vw, 1.5rem); background: var(--surface);
}
:global(body:has(.body-editor:modal)) { overflow: hidden; }
.body-editor:modal .metadata-overview { display: none; }
.body-editor:modal .editor-panes { --pane-height: 100%; flex: 1 1 0; min-height: 0; grid-template-rows: minmax(0, 1fr); }
.body-editor:modal .source { min-height: 0; resize: none; }
.editor-toolbar { display: flex; justify-content: space-between; align-items: center; gap: .75rem; margin-bottom: .65rem; flex-wrap: wrap; }
.body-actions { margin-inline-start: auto; }
.editor-zoom button:not(.icon-button) { min-inline-size: 4.25rem; font-size: .85rem; font-variant-numeric: tabular-nums; }
.media-label, .editor-hint, .small { font-size: .8rem; }
.editor-panes { --pane-height: max(50vh, 28rem); display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
.mode-split { grid-template-columns: minmax(0, var(--source-width)) .75rem minmax(0, var(--preview-width)); gap: 0; }
.editor-resize { position: relative; z-index: 1; }
.editor-resize::after { content: ''; position: absolute; inset: 0 -.375rem; }
.source { min-height: 28rem; height: var(--pane-height); width: 100%; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: calc(.9rem * var(--editor-zoom)); line-height: 1.6; padding: 1rem; }
.mode-split .source { resize: none; }
.editor-hint { margin-top: .5rem; display: flex; flex-wrap: wrap; justify-content: space-between; gap: .25rem 1rem; }
.metadata { min-width: 0; }
.metadata-overview { display: flex; align-items: baseline; flex-wrap: wrap; gap: .35rem .65rem; margin-bottom: .75rem; min-width: 0; font-size: .875rem; overflow-wrap: anywhere; }
.metadata-fields { border: 0; padding: 0; min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: .75rem 1rem; }
.file-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: .75rem 1rem; padding-top: .5rem; }
.content-path-field { display: grid; gap: .3rem; min-width: 0; }
.content-path-control { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .4rem; }
.file-path { display: grid; gap: .3rem; min-width: 0; font-size: .875rem; }
.file-path dd { padding: .45rem 0; color: var(--muted); overflow-wrap: anywhere; }
.readonly-path { font-size: .875rem; color: var(--muted); background: var(--surface); }
.editor-save-actions { flex-wrap: nowrap; }
.more-actions-trigger[aria-expanded="true"] { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--color-primary); }
.more-actions-trigger[aria-expanded="true"] :deep(.icon-tip) { display: none; }
.discard-action { color: var(--danger); }
.actions .button[aria-disabled="true"] { opacity: .5; cursor: default; }
.more-actions-panel { position: absolute; z-index: 2; inset-inline-end: 0; top: calc(100% + .25rem); background: var(--surface); border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; box-shadow: 0 .3rem 1rem #0003; }
.more-actions { position: relative; }
.more-actions-panel { display: grid; gap: .35rem; width: min(15rem, calc(100vw - 2rem)); }
.full-width { grid-column: 1 / -1; }
.danger-button { color: var(--danger); text-align: start; }
.editor-error { border: 1px solid var(--border); padding: 1rem; margin-bottom: 1rem; display: grid; gap: .75rem; }
@media (max-width: 750px) {
  .mode-split { grid-template-columns: minmax(0, 1fr); gap: .75rem; }
  .editor-panes .pane-divider.editor-resize { display: none; }
  .body-editor:modal .mode-split { grid-template-rows: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .metadata-fields, .file-fields, .content-path-control { grid-template-columns: minmax(0, 1fr); }
  .page-heading { position: relative; }
  .more-actions { position: static; }
}
</style>
