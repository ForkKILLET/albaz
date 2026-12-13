<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { PublicationConfirmation, PublicationPreview, PublicationResult } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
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
const error = shallowRef<UiMessage>()
const checking = ref(false)
const rechecking = ref(false)
const publishing = ref(false)
const confirming = ref(false)
const wait = ref(false)
const expanded = ref<string>()
const dirty = ref(false)
const article = computed(() => snapshot.value?.manifest.posts.find(post => post.id === props.focusedPost))
const busy = computed(() => checking.value || publishing.value || rechecking.value)
const states = {
  confirmed: 'publicationConfirmed', pending: 'publicationPending', unknown: 'publicationUnknown',
  timeout: 'publicationTimeout', 'not-configured': 'deploymentNotConfigured',
} as const satisfies Record<PublicationConfirmation['state'], string>
onBeforeRouteLeave(() => ! publishing.value)
onBeforeRouteUpdate(() => ! publishing.value)

const prepare = async () => {
  if (busy.value) return
  checking.value = true
  preview.value = undefined
  result.value = undefined
  error.value = undefined
  expanded.value = undefined
  dirty.value = false
  try { preview.value = await client.planPublish(props.focusedPost) }
  catch (cause) {
    dirty.value = cause instanceof ApiError && cause.code === 'git_publish_dirty'
    if (! dirty.value) error.value = describeError(cause)
  }
  finally { checking.value = false }
}

const publish = async () => {
  confirming.value = false
  if (busy.value || ! preview.value || ! preview.value.plan.commits.length) return
  const { target, revision, remoteRevision, sourceBranch, settingsRevision } = preview.value.plan
  publishing.value = true
  error.value = undefined
  try {
    result.value = await client.publish({
      expected: { target, revision, remoteRevision, sourceBranch, settingsRevision },
      wait: wait.value && !! capabilities.value?.deployment,
    })
    preview.value = undefined
  }
  catch (cause) {
    preview.value = undefined
    dirty.value = cause instanceof ApiError && cause.code === 'git_publish_dirty'
    if (! dirty.value) error.value = cause instanceof ApiError && cause.code === 'git_publish_plan_stale'
      ? message('publicationPlanChanged') : describeError(cause)
  }
  finally { publishing.value = false }
}
onMounted(() => { if (props.focusedPost) void prepare() })

const recheck = async () => {
  const reviewed = result.value ?? preview.value
  if (! reviewed || busy.value) return
  rechecking.value = true
  error.value = undefined
  try {
    const deployment = await client.checkPublication(reviewed.plan.revision)
    if (result.value) result.value = { ...result.value, deployment }
    else if (preview.value) preview.value = { ...preview.value, deployment }
  }
  catch (cause) { error.value = describeError(cause) }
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
    <p v-if="busy" role="status">{{ t(publishing ? 'publishing' : rechecking ? 'checkingDeployment' : 'preparingPublication') }}</p>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-if="dirty" class="error" role="alert">{{ t('publicationNeedsCommit') }} <RouterLink :to="{ name: 'versions' }">{{ t('pendingChanges') }}</RouterLink></p>
    <template v-if="result">
      <p role="status">{{ t(result.state === 'published' ? 'publicationPushed' : 'publicationAlreadyPushed', { target: result.target }) }} <code>{{ result.revision.slice(0, 8) }}</code></p>
      <p role="status" :class="result.deployment.state === 'confirmed' ? 'clean' : 'muted'">{{ t(states[result.deployment.state]) }}</p>
    </template>
    <template v-if="preview">
      <p>{{ t('publicationTarget') }}: <code>{{ preview.plan.target }}</code> · <code>{{ preview.plan.revision.slice(0, 8) }}</code></p>
      <p class="muted">{{ t(states[preview.deployment.state]) }}</p>
      <ul v-if="preview.warnings.length" class="publish-list">
        <li v-for="(warning, index) in preview.warnings" :key="index">{{ warning.message }}</li>
      </ul>
      <template v-if="preview.plan.commits.length">
        <h3>{{ t('publicationCommits') }}</h3>
        <p v-if="article" class="muted">{{ t(preview.focusedCommits?.length ? 'publicationHighlighting' : 'publicationNoArticleCommits', { title: article.title }) }}</p>
        <CommitList :commits="preview.plan.commits" :highlighted="preview.focusedCommits">
          <template #badge="{ commit }"><span v-if="preview.focusedCommits?.includes(commit.hash)" class="focused-badge">{{ t('publicationFocusedPost') }}</span></template>
          <template #actions="{ commit }">
            <IconButton icon="file-diff" :label="t('viewCommitChanges')" :aria-expanded="expanded === commit.hash" @click="expanded = expanded === commit.hash ? undefined : commit.hash" />
          </template>
          <template #detail="{ commit }"><CommitChanges v-if="expanded === commit.hash" :hash="commit.hash" :focused-post="focusedPost" /></template>
        </CommitList>
        <div class="actions">
          <label v-if="capabilities?.deployment" class="wait-check"><input v-model="wait" type="checkbox" :disabled="busy" />{{ t('waitForDeployment') }}</label>
          <button type="button" class="primary" :disabled="busy" @click="confirming = true">{{ t('pushCommits') }}</button>
        </div>
      </template>
      <p v-else class="muted">{{ t('noCommitsToPush') }}</p>
    </template>
    <div v-if="capabilities?.deployment && (result || preview && ! preview.plan.commits.length)" class="actions">
      <button type="button" :disabled="busy" @click="recheck">{{ t('recheckDeployment') }}</button>
    </div>
    <CommitDialog v-if="confirming && preview" :title="t('pushCommits')" :custom="false" @cancel="confirming = false" @confirm="publish">
      <p>{{ t('confirmPublication', { target: preview.plan.target }) }}</p>
    </CommitDialog>
  </div>
</template>

<style scoped>
.publish-heading { justify-content: space-between; }
.publish-list { padding-inline-start: 1.5rem; overflow-wrap: anywhere; }
.publish-list li + li { margin-top: .35rem; }
.wait-check { flex-direction: row; align-items: center; }
.focused-badge { color: var(--link); }
:deep(button[aria-expanded="true"]) { border-color: var(--color-primary); }
.fields { overflow-wrap: anywhere; }
</style>
