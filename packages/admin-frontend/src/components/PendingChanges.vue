<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { CommitFile, PendingVersionCommit } from '@albaz/admin-core/models'
import { MANIFEST_PATH, type CommitVersions } from '@albaz/schema'
import { useCommitFlow, versionChoices } from '../commit'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'
import FileDiff from './FileDiff.vue'
import IconButton from './IconButton.vue'
import MetadataDiff from './MetadataDiff.vue'
import PendingAsset from './PendingAsset.vue'
import { useRouter } from 'vue-router'
const router = useRouter()

const { client, customCommitMessage } = useAdmin()
const { t, n, describeError } = useAdminI18n()
const plan = shallowRef<PendingVersionCommit>()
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
  try {
    plan.value = await client.pendingCommit()
    if (! plan.value.excluded.length) showExcluded.value = false
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const { run, activeFile, requestFile, confirmFile, confirmingFile } = useCommitFlow(submitting, error, load)
const commitVersion = (path: string, version: CommitVersions[number]['version']) => {
  if (plan.value && ! submitting.value) requestFile({ type: 'workspace-file', path }, plan.value.revision, undefined, version)
}
const commit = (message?: string, versions?: CommitVersions) => {
  confirming.value = false
  if (! plan.value?.files.length || blocked.value) return
  const expectedRevision = plan.value.revision
  void run({ type: 'all' }, expectedRevision, message, versions)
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
    <template v-if="plan">
      <div class="actions workspace-heading">
        <div v-if="plan.excluded.length" class="button-group view-switch" role="group" :aria-label="t('workspace')">
          <button type="button" :aria-pressed="! showExcluded" @click="showExcluded = false">
            {{ t('pendingChanges') }} <span class="count-badge">{{ n(plan.files.length) }}</span>
          </button>
          <button type="button" :aria-pressed="showExcluded" @click="showExcluded = true">
            {{ t('otherChanges') }} <span class="count-badge">{{ n(plan.excluded.length) }}</span>
          </button>
        </div>
        <h2 v-else>{{ t('pendingChanges') }} <span class="count-badge">{{ n(plan.files.length) }}</span></h2>
        <button v-if="! showExcluded" class="primary" :disabled="submitting || blocked || ! plan.files.length" @click="confirming = true">{{ t(submitting && ! activeFile ? 'committing' : 'commitChanges') }}</button>
      </div>
      <section v-show="! showExcluded" class="fields" :aria-label="t('pendingChanges')">
        <p v-if="! plan.files.length" class="muted">{{ t('noPendingChanges') }}</p>
        <ul v-else class="diff-stack pending-list">
          <li v-for="file in plan.files" :key="file.path" class="diff-stack">
            <template v-if="file.path === MANIFEST_PATH && plan.manifestDiff">
              <MetadataDiff :before="plan.manifestDiff.before?.blog" :after="plan.manifestDiff.after.blog" :label="t('settingsBlog')" />
              <MetadataDiff v-for="post in manifestPosts" :key="post.id" :before="post.before" :after="post.after" :label="post.title" />
              <FileDiff :title="t('indexDiff')" :file="diffFile(file)" :patch="file.patch" :staging="file.staging"
                standalone :disabled="submitting || ! plan.branch" @commit="commitVersion(file.path, $event)" />
            </template>
            <template v-else>
              <FileDiff :file="diffFile(file)" :patch="file.patch" :blocked="file.blocked" :staging="file.staging"
                standalone :disabled="submitting || ! plan.branch" @commit="commitVersion(file.path, $event)" />
              <div v-if="file.revision" class="file-actions">
                <IconButton icon="pencil" :label="t('editFile', { path: file.path })" :disabled="submitting"
                  @click="router.push({ name: 'file', params: { path: file.path.split('/') }, query: { from: 'workspace' } })" />
                <PendingAsset v-if="file.staging?.state !== 'partial'" compact :path="file.path" :disabled="submitting || ! plan.branch"
                  @click="requestFile({ type: 'repository', path: file.path }, file.revision)" />
              </div>
            </template>
          </li>
        </ul>
      </section>
      <section v-if="showExcluded" class="fields" :aria-label="t('otherChanges')">
        <p class="muted">{{ t('otherChangesHint') }}</p>
        <ul class="diff-stack pending-list">
          <li v-for="file in plan.excluded" :key="file.path" class="diff-stack">
            <FileDiff :file="diffFile(file)" :load-patch="client.workspacePatch" />
          </li>
        </ul>
      </section>
    </template>
    <CommitDialog v-if="confirming && plan" :title="t('commitChanges')" :custom="customCommitMessage" :default-message="plan.message" :choices="versionChoices(plan.files)"
      @cancel="confirming = false" @confirm="commit">
      <p>{{ t('confirmPending', { count: n(plan.files.length), branch: plan.branch ?? '' }, plan.files.length) }}</p>
    </CommitDialog>
    <CommitDialog v-if="confirmingFile" :title="t('commitFile')" custom @confirm="confirmFile" @cancel="confirmingFile = undefined">
      <code>{{ confirmingFile.scope.path }}</code>
    </CommitDialog>
  </section>
</template>

<style scoped>
.workspace-heading { justify-content: space-between; overflow-wrap: anywhere; }
.workspace-heading > button { margin-inline-start: auto; }
.view-switch button, h2 { display: inline-flex; align-items: center; gap: .4rem; }
.view-switch { max-width: 100%; }
.view-switch button { justify-content: center; font-size: .9rem; }
.pending-list { list-style: none; padding: .75rem 0 0; border-block-start: 1px solid var(--border); }
.pending-list > li:has(> .file-actions) { position: relative; }
.pending-list > li:has(> .file-actions) :deep(details > summary) { padding-inline-end: 4rem; }
.file-actions { position: absolute; inset-inline-end: 0; inset-block-start: .125rem; display: flex; gap: .25rem; }
.file-actions .icon-button { background: transparent; border: 0; min-height: 1.5rem; width: 1.5rem; }
.file-actions .icon-button:hover { background: var(--accent-soft); }
</style>
