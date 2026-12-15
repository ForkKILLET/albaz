<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { PendingVersionCommit } from '@albaz/admin-core/models'
import { MANIFEST_PATH } from '@albaz/schema'
import { useCommitFlow } from '../commit'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'
import AppIcon from './AppIcon.vue'
import IconButton from './IconButton.vue'
import UnifiedDiff from './UnifiedDiff.vue'
import MetadataDiff from './MetadataDiff.vue'

const { client, customCommitMessage } = useAdmin()
const { t, n, describeError } = useAdminI18n()
const plan = shallowRef<PendingVersionCommit>()
const rawManifest = ref(false)
const excludedId = useId()
const showExcluded = ref(false)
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
  showExcluded.value = false
  try { plan.value = await client.pendingCommit() }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const { run } = useCommitFlow(submitting, error, load)
const commit = (message?: string) => {
  confirming.value = false
  if (! plan.value?.files.length || blocked.value) return
  const expectedRevision = plan.value.revision
  void run({ type: 'all' }, expectedRevision, message)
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
      <div class="commit-scope muted">
        <p v-if="! plan.branch" class="error">{{ t('checkoutBranch') }}</p>
        <p v-else>{{ t('currentBranch') }}: <code>{{ plan.branch }}</code></p>
        <template v-if="plan.excluded.length">
          <button type="button" class="disclosure" :aria-expanded="showExcluded" :aria-controls="excludedId" @click="showExcluded = ! showExcluded">
            {{ t('excludedFiles', { count: n(plan.excluded.length) }) }}
          </button>
          <ul v-show="showExcluded" :id="excludedId" class="excluded">
            <li v-for="file in showExcluded ? plan.excluded : []" :key="file.path"><code>{{ file.path }}</code></li>
          </ul>
        </template>
      </div>
      <p v-if="! plan.files.length" class="muted">{{ t('noPendingChanges') }}</p>
      <ul v-else class="diff-stack pending-list">
        <li v-for="file in plan.files" :key="file.path" class="diff-stack">
          <template v-if="file.path === MANIFEST_PATH && plan.manifestDiff">
            <MetadataDiff :before="plan.manifestDiff.before?.blog" :after="plan.manifestDiff.after.blog" :label="t('settingsBlog')" />
            <MetadataDiff v-for="post in manifestPosts" :key="post.id" :before="post.before" :after="post.after" :label="post.title" />
            <details @toggle="rawManifest = ($event.currentTarget as HTMLDetailsElement).open">
              <summary>{{ t('indexDiff') }} · <code>{{ file.path }}</code></summary>
              <UnifiedDiff v-if="rawManifest" :patch="file.patch" :label="file.path" class="pending-diff" />
            </details>
          </template>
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
    </template>
    <CommitDialog v-if="confirming && plan" :title="t('commitChanges')" :custom="customCommitMessage" :default-message="plan.message"
      @cancel="confirming = false" @confirm="commit">
      <p>{{ t('confirmPending', { count: n(plan.files.length), branch: plan.branch ?? '' }, plan.files.length) }}</p>
    </CommitDialog>
  </section>
</template>

<style scoped>
.pending-heading { justify-content: space-between; }
.commit-scope { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; overflow-wrap: anywhere; }
.commit-scope .disclosure { border: 0; background: transparent; padding-block: 0; padding-inline-end: 0; min-height: 1.5rem; font-size: .875rem; }
.commit-scope .disclosure:is(:hover, :focus-visible) { color: var(--color-fg); }
.excluded {
  flex-basis: 100%; min-width: 0; max-height: 12rem; overflow: auto; padding: .5rem .75rem;
  list-style: none; background: var(--input); border-radius: .3rem; font-size: .875rem;
}
.pending-list { list-style: none; padding: .75rem 0 0; border-block-start: 1px solid var(--border); }
.pending-list summary .small { margin-inline-start: .65rem; font-size: .85rem; }
.file-kind { margin-inline: .25rem; vertical-align: -.15em; }
.file-kind.added { color: var(--success); }
.file-kind.modified { color: var(--warning); }
.file-kind.removed { color: var(--danger); }
.pending-list details p, .pending-diff { margin-block-start: .5rem; }
</style>
