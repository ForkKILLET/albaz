<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import type { CommitRewordResult, PostSnapshot, PostVersionCommit, RemoteVersionHead } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from './IconButton.vue'
import PostComparison from './PostComparison.vue'
import CommitList from './CommitList.vue'
import CommitChanges from './CommitChanges.vue'
import Pagination from './Pagination.vue'
import CommitDialog from './CommitDialog.vue'
import RewordDialog from './RewordDialog.vue'
import FileVersion from './FileVersion.vue'
import type { RepositoryFile } from '@albaz/schema'

const props = defineProps<{ file?: RepositoryFile, postId?: string, initialCommit?: string, draftDirty?: boolean, restoreDisabled?: boolean }>()
const emit = defineEmits<{ restore: [version: Pick<PostSnapshot, 'post' | 'content'>], restoreFile: [text: string] }>()
const { client, toast } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const commits = shallowRef<Array<Omit<PostVersionCommit, 'changes'> & { changes?: string[] }>>([])
const comparison = shallowRef<Awaited<ReturnType<typeof client.postDiff>>>()
const selected = ref<string>()
const expanded = ref(props.initialCommit)
const loading = ref(true)
const page = ref(1)
let cursors: (string | undefined)[] = [undefined]
const nextCursor = ref<string | null>(null)
const heading = useTemplateRef('heading')
const comparing = ref(false)
const confirmingRestore = ref(false)
const rewording = ref<string>()
const error = shallowRef<UiMessage>()
const remoteHead = shallowRef<RemoteVersionHead | null>(null)
const checkingRemote = ref(false)
const remoteError = ref(false)

const changeLabels = {
  created: 'postCreated', removed: 'postRemoved', title: 'title', summary: 'summary', tags: 'tags',
  route: 'routePath', createdAt: 'created', updatedAt: 'updated', 'content.path': 'contentPath',
  'content.mediaType': 'mediaType', 'content.revision': 'content', 'content.dependencies': 'dependencies',
} as const
const fields = (changes: string[]) => changes.map(field => {
  const key = changeLabels[field as keyof typeof changeLabels]
  return key ? t(key) : field
}).join(' · ')

const loadPage = async (target: number, reload = false) => {
  loading.value = true
  error.value = undefined
  selected.value = undefined
  comparison.value = undefined
  try {
    const cursor = cursors[target - 1]
    const response = await (props.file ? client.fileLog(props.file.path, reload, cursor)
      : props.postId ? client.postLog(props.postId, reload, cursor) : client.gitLog(reload, cursor))
    commits.value = response.commits
    nextCursor.value = response.nextCursor
    page.value = target
    if (response.nextCursor) cursors[target] = response.nextCursor
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const load = (reload = false) => {
  if (! props.file) void loadRemote(reload)
  cursors = [undefined]
  commits.value = []
  nextCursor.value = null
  page.value = 1
  expanded.value = props.initialCommit
  return loadPage(1, reload)
}

const goToPage = async (target: number) => {
  expanded.value = undefined
  await loadPage(target)
  await nextTick()
  heading.value?.scrollIntoView({ block: 'start' })
  heading.value?.focus({ preventScroll: true })
}

const loadRemote = async (reload: boolean) => {
  remoteHead.value = null
  remoteError.value = false
  checkingRemote.value = true
  try { remoteHead.value = await client.remoteHead(reload) }
  catch { remoteError.value = true }
  finally { checkingRemote.value = false }
}

const compare = async (hash: string) => {
  if (! props.postId) return
  selected.value = hash
  comparison.value = undefined
  error.value = undefined
  comparing.value = true
  try { comparison.value = await client.postDiff(props.postId, hash) }
  catch (cause) { error.value = describeError(cause) }
  finally { comparing.value = false }
}

const restore = () => {
  confirmingRestore.value = false
  if (! props.restoreDisabled && comparison.value?.remote && comparison.value.local) emit('restore', comparison.value.remote)
}

const reworded = async (result: CommitRewordResult) => {
  rewording.value = undefined
  if (result.state !== 'rewritten') return
  await load()
  await nextTick()
  heading.value?.focus()
  toast.value = message('rewordSuccess')
}

onMounted(load)
</script>

<template>
  <section class="fields" :aria-label="t('commitHistory')">
    <div class="actions history-heading">
      <h2 ref="heading" tabindex="-1">{{ t('commitHistory') }}</h2>
      <IconButton icon="sync" :label="t('refreshHistory')" :disabled="loading || comparing || checkingRemote" @click="load(true)" />
    </div>
    <p v-if="checkingRemote" class="muted small" role="status">{{ t('checkingRemoteHead') }}</p>
    <p v-else-if="remoteError" class="muted small" role="status">{{ t('remoteHeadUnavailable') }}</p>
    <p v-else-if="remoteHead" class="actions text-row muted small">
      <span>{{ t(remoteHead.source === 'publication' ? 'publicationHead' : 'upstreamHead') }}:</span>
      <code>{{ remoteHead.target }}</code>
      <code v-if="remoteHead.revision" :title="remoteHead.revision">{{ remoteHead.revision.slice(0, 8) }}</code>
      <span v-else>{{ t('remoteBranchMissing') }}</span>
    </p>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="! commits.length && ! error" class="muted">{{ t('noCommits') }}</p>
    <CommitList v-else :commits="commits">
      <template #badge="{ commit }">
        <span v-if="commit.hash === remoteHead?.revision" class="remote-badge">{{ t(remoteHead.source === 'publication' ? 'publicationHead' : 'upstreamHead') }}</span>
      </template>
      <template #summary="{ commit }">
        <p v-if="commit.changes?.length" class="muted small">{{ fields(commit.changes) }}</p>
      </template>
      <template #actions="{ commit }">
        <IconButton icon="file-diff" :label="t('viewCommitChanges')" :aria-expanded="expanded === commit.hash" @click="expanded = expanded === commit.hash ? undefined : commit.hash" />
        <IconButton v-if="postId" icon="code" :label="t('compareWithSaved')" :disabled="comparing" :aria-pressed="selected === commit.hash" @click="compare(commit.hash)" />
        <IconButton v-if="! file" icon="pencil" :label="t('rewordCommit')" :disabled="commit.hash === remoteHead?.revision" @click="rewording = commit.hash" />
      </template>
      <template #detail="{ commit }">
        <template v-if="expanded === commit.hash">
          <FileVersion v-if="file" :hash="commit.hash" :file="file" :dirty="draftDirty" :disabled="restoreDisabled" @restore="emit('restoreFile', $event)" />
          <CommitChanges v-else :hash="commit.hash" :post-id="postId" />
        </template>
      </template>
    </CommitList>
    <Pagination :page="page" :has-next="!! nextCursor" :busy="loading || comparing" @change="goToPage" />
    <section v-if="! loading && expanded && ! commits.some(commit => commit.hash === expanded)" class="fields" :aria-label="t('openWholeCommit')">
      <p>{{ t('openWholeCommit') }} <code>{{ expanded.slice(0, 8) }}</code></p>
      <CommitChanges :hash="expanded" />
    </section>
    <p v-if="comparing" role="status">{{ t('loading') }}</p>
    <section v-if="comparison" class="fields" :aria-label="t('compareWithSaved')">
      <div class="actions history-heading">
        <h2>{{ t('compareWithSaved') }}</h2>
        <button v-if="comparison.remote && comparison.local" type="button" :disabled="restoreDisabled" @click="confirmingRestore = true">{{ t('restoreAsDraft') }}</button>
      </div>
      <PostComparison :comparison="comparison" :remote-label="t('historicalVersion')" :revision="selected" />
      <CommitDialog v-if="confirmingRestore" :title="t('restoreAsDraft')" :custom="false" @cancel="confirmingRestore = false" @confirm="restore">
        <p>{{ t('restoreAsDraftHelp') }}</p>
        <p v-if="comparison.remote?.post.content.path !== comparison.local?.post.content.path" class="muted">{{ t('restoreMovedContent') }}</p>
        <p v-if="draftDirty">{{ t('restoreReplacesDraft') }}</p>
      </CommitDialog>
    </section>
    <RewordDialog v-if="rewording" :hash="rewording" @cancel="rewording = undefined" @done="reworded" />
  </section>
</template>

<style scoped>
.history-heading { justify-content: space-between; }
.history-heading h2 { scroll-margin-block-start: 4.5rem; }
:deep(button[aria-pressed="true"]), :deep(button[aria-expanded="true"]) { border-color: var(--color-primary); }
.small { font-size: .85rem; }
.remote-badge { border-radius: 999px; padding: .1rem .5rem; background: var(--accent-soft); color: var(--link); }
.actions code { overflow-wrap: anywhere; }
</style>
