<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { PendingVersionCommit } from '@albaz/admin-core/models'
import { MANIFEST_PATH } from '@albaz/schema'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'
import AppIcon from './AppIcon.vue'
import IconButton from './IconButton.vue'
import UnifiedDiff from './UnifiedDiff.vue'
import MetadataDiff from './MetadataDiff.vue'

const { client, notice, customCommitMessage } = useAdmin()
const { t, n, message, describeError } = useAdminI18n()
const plan = shallowRef<PendingVersionCommit>()
const rawManifest = ref(false)
const error = shallowRef<UiMessage>()
const loading = ref(true)
const submitting = ref(false)
const confirming = ref(false)
const blocked = computed(() => ! plan.value?.branch || plan.value.files.some(file => file.blocked))
const fileKind = (worktree: string) => worktree === 'D' ? 'removed' : worktree === '?' || worktree === 'A' ? 'added' : 'modified'
const fileLabels = { removed: 'fileDeleted', added: 'fileAdded', modified: 'fileModified' } as const
const manifestPosts = computed(() => {
  const diff = plan.value?.manifestDiff
  if (! diff) return []
  const before = new Map(diff.before?.posts.map(post => [post.id, post]))
  const after = new Map(diff.after.posts.map(post => [post.id, post]))
  return [...new Set([...after.keys(), ...before.keys()])].flatMap(id => {
    const previous = before.get(id)
    const next = after.get(id)
    if (JSON.stringify(previous) === JSON.stringify(next)) return []
    return [{ id, before: previous, after: next, title: (next ?? previous)!.title }]
  })
})
onBeforeRouteLeave(() => ! submitting.value)
onBeforeRouteUpdate(() => ! submitting.value)

const load = async () => {
  loading.value = true
  error.value = undefined
  plan.value = undefined
  rawManifest.value = false
  try { plan.value = await client.pendingCommit() }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const commit = async (summary?: string) => {
  confirming.value = false
  if (! plan.value?.files.length || blocked.value || submitting.value) return
  submitting.value = true
  error.value = undefined
  try {
    const result = await client.commitPending({ expectedRevision: plan.value.revision, ...(summary === undefined ? {} : { message: summary }) })
    notice.value = result.state === 'committed' ? message('commitCreated', { hash: result.hash?.slice(0, 8) ?? '' }) : message('noPendingChanges')
    await load()
  }
  catch (cause) {
    if (cause instanceof ApiError && ['git_commit_plan_stale', 'git_head_changed', 'git_index_changed'].includes(cause.code)) {
      await load()
      if (! error.value) error.value = message('pendingChanged')
    }
    else error.value = describeError(cause)
  }
  finally { submitting.value = false }
}

onMounted(load)
</script>

<template>
  <section class="fields" :aria-label="t('pendingChanges')">
    <div class="actions pending-heading">
      <div>
        <h2>{{ t('pendingChanges') }}</h2>
        <p class="muted">{{ t('pendingIntro') }}</p>
      </div>
      <div class="actions">
        <IconButton icon="sync" :label="t('refresh')" :disabled="loading || submitting" @click="load" />
        <button class="primary" :disabled="loading || submitting || blocked || ! plan?.files.length" @click="confirming = true">{{ t(submitting ? 'committing' : 'commitChanges') }}</button>
      </div>
    </div>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <template v-if="plan">
      <p v-if="! plan.branch" class="error">{{ t('checkoutBranch') }}</p>
      <p v-else class="muted">{{ t('currentBranch') }}: <code>{{ plan.branch }}</code></p>
      <p v-if="! plan.files.length" class="muted">{{ t('noPendingChanges') }}</p>
      <ul v-else class="pending-list">
        <li v-for="file in plan.files" :key="file.path">
          <div v-if="file.path === MANIFEST_PATH && plan.manifestDiff" class="fields pending-manifest">
            <MetadataDiff :before="plan.manifestDiff.before?.blog" :after="plan.manifestDiff.after.blog" :label="t('settingsBlog')" />
            <MetadataDiff v-for="post in manifestPosts" :key="post.id" :before="post.before" :after="post.after" :label="post.title" />
            <details @toggle="rawManifest = ($event.currentTarget as HTMLDetailsElement).open">
              <summary>{{ t('indexDiff') }} · <code>{{ file.path }}</code></summary>
              <UnifiedDiff v-if="rawManifest" :patch="file.patch" :label="file.path" class="pending-diff" />
            </details>
          </div>
          <details v-else>
            <summary>
              <AppIcon v-if="! file.blocked" :name="`diff-${fileKind(file.worktree)}`" :label="t(fileLabels[fileKind(file.worktree)])"
                class="file-kind" :class="fileKind(file.worktree)" />
              <code>{{ file.path }}</code>
              <span v-if="file.blocked" class="muted small">{{ t(file.blocked === 'staged' ? 'stagedFile' : 'unsupportedFile') }}</span>
            </summary>
            <p v-if="file.blocked" class="muted">{{ t(file.blocked === 'staged' ? 'stagedFileHelp' : 'unsupportedFileHelp') }}</p>
            <UnifiedDiff v-else :patch="file.patch" :label="file.path" class="pending-diff" />
          </details>
        </li>
      </ul>
      <details v-if="plan.excluded.length" class="excluded">
        <summary>{{ t('excludedFiles', { count: n(plan.excluded.length) }, plan.excluded.length) }}</summary>
        <ul><li v-for="file in plan.excluded" :key="file.path"><code>{{ file.path }}</code></li></ul>
      </details>
    </template>
    <CommitDialog v-if="confirming && plan" :title="t('commitChanges')" :custom="customCommitMessage" :default-message="plan.message"
      @cancel="confirming = false" @confirm="commit">
      <p>{{ t('confirmPending', { count: n(plan.files.length), branch: plan.branch ?? '' }, plan.files.length) }}</p>
    </CommitDialog>
  </section>
</template>

<style scoped>
.pending-heading { justify-content: space-between; }
.pending-list { list-style: none; padding: 0; }
.pending-list li { border-block-start: 1px solid var(--border); }
.pending-list details { padding-block: .75rem; }
.pending-manifest { padding-block-start: .75rem; }
.pending-manifest > details { padding-block-start: 0; }
summary { cursor: pointer; overflow-wrap: anywhere; }
.pending-list summary .small { margin-inline-start: .65rem; font-size: .85rem; }
.file-kind { margin-inline: .25rem; vertical-align: -.15em; }
.file-kind.added { color: var(--success); }
.file-kind.modified { color: var(--warning); }
.file-kind.removed { color: var(--danger); }
.pending-list details p, .pending-diff, .excluded ul { margin-block-start: .5rem; }
.excluded ul { padding-inline-start: 1.5rem; overflow-wrap: anywhere; }
</style>
