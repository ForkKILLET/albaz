<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { CommitFile, PendingVersionCommit } from '@albaz/admin-core/models'
import { MANIFEST_PATH } from '@albaz/schema'
import { useCommitFlow } from '../commit'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'
import FileDiff from './FileDiff.vue'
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
const diffFile = ({ path, index, worktree }: PendingVersionCommit['excluded'][number]): CommitFile => {
  const state = worktree === '.' ? index : worktree
  const kind = state === 'D' ? 'removed' : state === '?' || state === 'A' || index === 'A' ? 'added' : 'modified'
  return { path, kind }
}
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
  <section class="fields" :aria-label="t('workspace')">
    <div class="actions workspace-heading">
      <p v-if="loading" role="status">{{ t('loading') }}</p>
      <p v-else-if="plan?.branch" class="muted">{{ t('currentBranch') }}: <code>{{ plan.branch }}</code></p>
      <p v-else-if="plan" class="error">{{ t('checkoutBranch') }}</p>
      <IconButton icon="sync" :label="t('refresh')" :disabled="loading || submitting" @click="load" />
    </div>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <section v-if="plan" class="fields" :aria-label="t('pendingChanges')">
      <div class="actions workspace-heading">
        <h2>{{ t('pendingChanges') }} <span class="muted">({{ n(plan.files.length) }})</span></h2>
        <button class="primary" :disabled="submitting || blocked || ! plan.files.length" @click="confirming = true">{{ t(submitting ? 'committing' : 'commitChanges') }}</button>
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
          <FileDiff v-else :file="diffFile(file)" :patch="file.patch" :blocked="file.blocked" />
        </li>
      </ul>
    </section>
    <section v-if="plan?.excluded.length" class="diff-stack" :aria-label="t('otherChanges')">
      <h2>
        <button type="button" class="disclosure" :aria-expanded="showExcluded" :aria-controls="excludedId" @click="showExcluded = ! showExcluded">
          {{ t('otherChanges') }} <span class="muted">({{ n(plan.excluded.length) }})</span>
        </button>
      </h2>
      <div v-show="showExcluded" :id="excludedId" class="fields">
        <p class="muted">{{ t('otherChangesHint') }}</p>
        <ul v-if="showExcluded" class="diff-stack pending-list">
          <li v-for="file in plan.excluded" :key="file.path" class="diff-stack">
            <FileDiff :file="diffFile(file)" :load-patch="client.workspacePatch" />
          </li>
        </ul>
      </div>
    </section>
    <CommitDialog v-if="confirming && plan" :title="t('commitChanges')" :custom="customCommitMessage" :default-message="plan.message"
      @cancel="confirming = false" @confirm="commit">
      <p>{{ t('confirmPending', { count: n(plan.files.length), branch: plan.branch ?? '' }, plan.files.length) }}</p>
    </CommitDialog>
  </section>
</template>

<style scoped>
.workspace-heading { justify-content: space-between; overflow-wrap: anywhere; }
.workspace-heading > button { margin-inline-start: auto; }
h2 .muted { font-weight: 400; }
h2 .disclosure { border: 0; background: transparent; padding-block: 0; padding-inline-end: 0; }
.pending-list { list-style: none; padding: .75rem 0 0; border-block-start: 1px solid var(--border); }
.pending-diff { margin-block-start: .5rem; }
</style>
