<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { PublicationConfirmation, PublicationPreview, PublicationResult } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { dependencyIssueLabels } from '../dependency-status'
import { useAdminI18n, type UiMessage } from '../i18n'
import { postLocation } from '../post-route'
import CommitDialog from './CommitDialog.vue'
import CommitList from './CommitList.vue'
import CommitChanges from './CommitChanges.vue'
import IconButton from './IconButton.vue'

const props = defineProps<{ focusedPost?: string }>()
const { client, capabilities, snapshot } = useAdmin()
const { t, message, describeError } = useAdminI18n()
const preview = shallowRef<PublicationPreview>()
const result = shallowRef<PublicationResult>()
const deployment = shallowRef<PublicationConfirmation>()
const error = shallowRef<UiMessage>()
const deploymentError = shallowRef<UiMessage>()
const checking = ref(false)
const rechecking = ref(false)
const publishing = ref(false)
const confirming = ref(false)
const wait = ref(false)
const waiting = ref(false)
const statusBar = useTemplateRef('statusBar')
const expanded = ref<string>()
const dirty = ref(false)
const article = computed(() => snapshot.value?.manifest.posts.find(post => post.id === props.focusedPost))
const busy = computed(() => checking.value || publishing.value || rechecking.value)
const reviewed = computed(() => result.value ?? preview.value)
const canRecheck = computed(() => ! busy.value && (result.value || preview.value && ! preview.value.plan.commits.length))
const dependencies = computed(() => rechecking.value ? undefined : deployment.value?.dependencies)
const showDependencies = computed(() => capabilities.value?.deployment
  && (dependencies.value || snapshot.value?.manifest.posts.some(post => post.content.dependencies?.length)))
const unconfirmedDependencies = computed(() => dependencies.value?.issues.filter(issue => issue.state === 'missing' || issue.state === 'changed').length ?? 0)
const states = {
  confirmed: 'publicationConfirmed', pending: 'publicationPending', unknown: 'publicationUnknown',
  timeout: 'publicationTimeout', 'not-configured': 'deploymentNotConfigured',
} as const satisfies Record<PublicationConfirmation['state'], string>
onBeforeRouteLeave(() => ! publishing.value)
onBeforeRouteUpdate(() => ! publishing.value)

const revealStatus = async () => {
  await nextTick()
  statusBar.value?.scrollIntoView({ block: 'nearest' })
  statusBar.value?.focus({ preventScroll: true })
}

const prepare = async () => {
  if (busy.value) return
  checking.value = true
  preview.value = undefined
  result.value = undefined
  deployment.value = undefined
  deploymentError.value = undefined
  error.value = undefined
  expanded.value = undefined
  dirty.value = false
  try {
    preview.value = await client.planPublish(props.focusedPost)
    deployment.value = preview.value.deployment
  }
  catch (cause) {
    dirty.value = cause instanceof ApiError && cause.code === 'git_publish_dirty'
    error.value = describeError(cause)
  }
  finally { checking.value = false }
}

const publish = async () => {
  confirming.value = false
  if (busy.value || ! preview.value || ! preview.value.plan.commits.length) return
  const { target, revision, remoteRevision, sourceBranch, settingsRevision } = preview.value.plan
  publishing.value = true
  error.value = undefined
  deployment.value = undefined
  deploymentError.value = undefined
  const waitForLive = wait.value && !! capabilities.value?.deployment
  void revealStatus()
  try {
    result.value = await client.publish({ expected: { target, revision, remoteRevision, sourceBranch, settingsRevision } })
    preview.value = undefined
  }
  catch (cause) {
    preview.value = undefined
    dirty.value = cause instanceof ApiError && cause.code === 'git_publish_dirty'
    error.value = cause instanceof ApiError && cause.code === 'git_publish_plan_stale'
      ? message('publicationPlanChanged') : describeError(cause)
  }
  finally { publishing.value = false }
  if (result.value) await recheck(waitForLive)
}
onMounted(() => { if (props.focusedPost) void prepare() })

const recheck = async (waitForLive = false) => {
  if (! reviewed.value || busy.value) return
  const { revision } = reviewed.value.plan
  rechecking.value = true
  waiting.value = waitForLive
  deploymentError.value = undefined
  try {
    deployment.value = await client.checkPublication(revision, waitForLive)
  }
  catch (cause) { deploymentError.value = describeError(cause) }
  finally { rechecking.value = false }
}
</script>

<template>
  <div class="fields">
    <div class="actions publish-heading">
      <p class="muted">{{ t('publicationHelp') }}</p>
      <div class="actions">
        <RouterLink v-if="article" :to="postLocation(article.route.path)">{{ t('openPost') }}</RouterLink>
        <button type="button" :disabled="busy" @click="prepare">{{ t('reviewPublication') }}</button>
      </div>
    </div>
    <section ref="statusBar" class="notice publication-status" tabindex="-1" :aria-label="t('publicationStatus')">
      <dl class="publication-stages">
        <div>
          <dt>{{ t('publicationGitStage') }}</dt>
          <dd>
            <p v-if="error || dirty" class="error" role="alert">
              <template v-if="dirty">{{ t('publicationNeedsCommit') }} <RouterLink :to="{ name: 'versions' }">{{ t('pendingChanges') }}</RouterLink></template>
              <template v-else>{{ error?.() }}</template>
            </p>
            <p v-else role="status" :class="result ? 'clean' : ! reviewed && ! checking ? 'muted' : undefined">
              <template v-if="publishing && reviewed">{{ t('publishing') }} <code>{{ reviewed.plan.target }}</code></template>
              <template v-else-if="result">{{ t(result.state === 'published' ? 'publicationPushed' : 'publicationAlreadyPushed', { target: result.target }) }} <code>{{ result.revision.slice(0, 8) }}</code></template>
              <template v-else-if="preview">{{ t(preview.plan.commits.length ? 'publicationReady' : 'noCommitsToPush') }} <code>{{ preview.plan.target }}</code> · <code>{{ preview.plan.revision.slice(0, 8) }}</code></template>
              <template v-else>{{ t(checking ? 'preparingPublication' : 'publicationNotReviewed') }}</template>
            </p>
          </dd>
        </div>
        <div>
          <dt>{{ t('publicationLiveStage') }}</dt>
          <dd>
            <p v-if="deploymentError" class="error" role="alert">{{ deploymentError() }}</p>
            <p v-else role="status" :class="deployment?.state === 'confirmed' && ! rechecking ? 'clean' : 'muted'">
              {{ t(! capabilities?.deployment ? 'deploymentNotConfigured' : rechecking ? waiting ? 'publicationWaiting' : 'publicationCheckingLive' : publishing ? 'publicationCheckAfterPush' : deployment ? states[deployment.state] : 'publicationCheckAfterReview') }}
            </p>
          </dd>
        </div>
        <div v-if="showDependencies">
          <dt>{{ t('publicationDependencies') }}</dt>
          <dd>
            <div role="region" :aria-label="t('publicationDependencies')">
              <details v-if="dependencies?.issues.length" class="dependency-issues">
                <summary class="dependency-warning"><span role="status">
                  {{ unconfirmedDependencies ? t('dependencyDeploymentWarning', { count: unconfirmedDependencies }, unconfirmedDependencies) : t('publicationDependencyIssues') }}
                </span></summary>
                <ul class="publish-list">
                  <li v-for="issue in dependencies.issues" :key="issue.path">
                    <code>{{ issue.path }}</code> · {{ t(dependencyIssueLabels[issue.state]) }}
                  </li>
                </ul>
              </details>
              <p v-else-if="dependencies" class="clean" role="status">{{ t('publicationDependenciesConfirmed', { count: dependencies.count }, dependencies.count) }}</p>
              <p v-else class="muted" role="status">{{ t(checking || rechecking ? 'checkingDependencyDeployment' : 'publicationDependenciesNotChecked') }}</p>
            </div>
          </dd>
        </div>
      </dl>
      <button v-if="capabilities?.deployment" type="button" :disabled="! canRecheck" @click="recheck()">{{ t('recheckDeployment') }}</button>
    </section>
    <details v-if="dirty && error">
      <summary>{{ t('publicationUncommittedFiles') }}</summary>
      <p class="error">{{ error() }}</p>
    </details>
    <template v-if="preview">
      <ul v-if="preview.warnings.length" class="publish-list">
        <li v-for="(warning, index) in preview.warnings" :key="index">{{ warning.message }}</li>
      </ul>
      <template v-if="preview.plan.commits.length">
        <h3>{{ t('publicationCommits') }}</h3>
        <p v-if="article" class="muted">{{ t(preview.focusedCommits?.length ? 'publicationHighlighting' : 'publicationNoArticleCommits', { title: article.title }) }}</p>
        <CommitList :commits="preview.plan.commits" no-top-border>
          <template #badge="{ commit }"><span v-if="preview.focusedCommits?.includes(commit.hash)" class="focused-badge">{{ t('publicationFocusedPost') }}</span></template>
          <template #actions="{ commit }">
            <IconButton icon="file-diff" :label="t('viewCommitChanges')" :aria-expanded="expanded === commit.hash" @click="expanded = expanded === commit.hash ? undefined : commit.hash" />
          </template>
          <template #detail="{ commit }"><CommitChanges v-if="expanded === commit.hash" :hash="commit.hash" :focused-post="focusedPost" /></template>
        </CommitList>
        <div class="actions">
          <button type="button" class="primary" :disabled="busy" @click="confirming = true">{{ t('pushCommits') }}</button>
          <label v-if="capabilities?.deployment" class="checkbox-label"><input v-model="wait" type="checkbox" :disabled="busy" /><span>{{ t('waitForDeployment') }}</span></label>
        </div>
      </template>
    </template>
    <CommitDialog v-if="confirming && preview" :title="t('pushCommits')" :custom="false" @cancel="confirming = false" @confirm="publish">
      <p>{{ t('confirmPublication', { target: preview.plan.target }) }}</p>
    </CommitDialog>
  </div>
</template>

<style scoped>
.publish-heading { justify-content: space-between; }
.publication-status { margin-bottom: 0; flex-wrap: wrap; align-items: center; }
.publication-stages { display: grid; flex: 1 1 25rem; min-width: 0; grid-template-columns: max-content minmax(0, 1fr); gap: .35rem .85rem; }
.publication-stages > div { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: baseline; }
.publication-stages dt { font-weight: 600; }
/* Keep the status paragraph's line height when branch names and hashes use a different font. */
.publication-stages dd > p code { line-height: 0; }
.publication-status > button { background: var(--input); border-color: var(--border); }
@media (max-width: 600px) {
  .publication-stages { grid-template-columns: minmax(0, 1fr); }
  .publication-stages > div { row-gap: .1rem; }
  .publication-stages dd { min-block-size: 2lh; }
}
.publish-list { padding-inline-start: 1.5rem; overflow-wrap: anywhere; }
.publish-list li + li { margin-top: .35rem; }
.dependency-warning { color: var(--warning); }
.dependency-issues .publish-list { margin-block-start: .35rem; }
.focused-badge { border-radius: 999px; background: var(--accent-soft); color: var(--link); padding: .1rem .5rem; white-space: nowrap; }
:deep(button[aria-expanded="true"]) { border-color: var(--color-primary); }
.fields { overflow-wrap: anywhere; }
</style>
