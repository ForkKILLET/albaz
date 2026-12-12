<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import type { ContentStatusReport, ValidationIssueCode, ValidationReport } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import { postLocation } from '../post-route'
import CommitDialog from '../components/CommitDialog.vue'
import IconButton from '../components/IconButton.vue'
import BlogSettings from '../components/BlogSettings.vue'

const { client, capabilities, snapshot, refresh, notice } = useAdmin()
const { t, n, message, describeError } = useAdminI18n()
const validation = shallowRef<ValidationReport>()
const status = shallowRef<ContentStatusReport>()
const selected = ref<string[]>([])
const checking = ref(true)
const syncing = ref(false)
const confirming = ref(false)
const error = shallowRef<UiMessage>()
const byId = computed(() => new Map(snapshot.value?.manifest.posts.map(post => [post.id, post])))
const candidates = computed(() => status.value?.posts.filter(post => post.actualRevision !== null && (post.state === 'modified' || post.state === 'uninitialized')) ?? [])
const visibleIssues = computed(() => validation.value?.issues.filter(issue =>
  ! status.value || (issue.code !== 'content_revision_missing' && issue.code !== 'content_revision_mismatch'),
) ?? [])
const issueLabels = {
  manifest_unreadable: 'manifestUnreadable', manifest_outside_data_root: 'manifestOutside',
  manifest_invalid_json: 'manifestInvalidJson', manifest_invalid: 'manifestInvalid',
  content_missing: 'stateMissing', content_unreadable: 'stateUnreadable', content_not_file: 'contentNotFile',
  content_outside_data_root: 'stateOutside', content_empty: 'contentEmpty',
  content_revision_missing: 'stateUninitialized', content_revision_mismatch: 'stateModified',
  content_link_invalid: 'contentLinkInvalid', content_post_link_missing: 'contentLinkMissing',
} as const satisfies Record<ValidationIssueCode, string>

const load = async () => {
  checking.value = true
  error.value = undefined
  validation.value = undefined
  status.value = undefined
  selected.value = []
  try {
    const [checked, local, metadata] = await Promise.allSettled([client.validate(), client.status(), refresh()])
    if (checked.status === 'rejected') throw checked.reason
    validation.value = checked.value
    if (local.status === 'fulfilled') status.value = local.value
    else if (! checked.value.issues.some(issue => issue.code.startsWith('manifest_'))) throw local.reason
    if (metadata.status === 'rejected' && ! checked.value.issues.some(issue => issue.code.startsWith('manifest_'))) throw metadata.reason
    selected.value = candidates.value.map(post => post.id)
  }
  catch (cause) { error.value = describeError(cause) }
  finally { checking.value = false }
}

const sync = async () => {
  confirming.value = false
  if (! status.value || ! selected.value.length || checking.value || syncing.value) return
  const reviewed = status.value
  const ids = [...selected.value]
  syncing.value = true
  error.value = undefined
  try {
    const contentRevisions = Object.fromEntries(candidates.value.filter(post => ids.includes(post.id)).map(post => [post.id, post.actualRevision!]))
    const result = await client.sync({ ids, contentRevisions, expectedManifestRevision: reviewed.manifestRevision, commit: false })
    notice.value = message('syncComplete', { count: n(result.posts.filter(post => post.state !== 'clean').length) })
    await load()
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.code === 'revision_conflict') {
      await load()
      if (! error.value) error.value = message('syncReviewChanged')
    }
    else error.value = describeError(cause)
  }
  finally { syncing.value = false }
}

onBeforeRouteLeave(() => ! syncing.value)
onMounted(load)
</script>

<template>
  <div class="page-heading">
    <div>
      <h1>{{ t('overview') }}</h1>
      <p v-if="snapshot" class="muted">{{ snapshot.manifest.blog.title }}</p>
    </div>
    <IconButton icon="sync" :label="t('refresh')" :disabled="checking || syncing" @click="load" />
  </div>

  <div class="fields">
    <dl class="overview-stats">
      <div><dt>{{ t('posts') }}</dt><dd>{{ snapshot ? n(snapshot.manifest.posts.length) : '—' }}</dd></div>
      <div>
        <dt>{{ t('validation') }}</dt>
        <dd v-if="validation">{{ t(! validation.valid ? 'validationErrors' : validation.issues.length ? 'validationWarnings' : 'validationPassed') }}</dd>
        <dd v-else>—</dd>
      </div>
      <div><dt>{{ t('localSync') }}</dt><dd>{{ status ? n(candidates.length) : '—' }}</dd></div>
      <div><dt>{{ t('onlineAddress') }}</dt><dd>{{ capabilities?.deploymentUrl ?? t(capabilities?.deployment ? 'deploymentAddressUnavailable' : 'deploymentNotConfigured') }}</dd></div>
    </dl>

    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-if="checking" role="status">{{ t('checkingBlog') }}</p>
    <section v-if="status" class="fields" aria-labelledby="sync-heading">
      <div class="actions overview-heading">
        <h2 id="sync-heading">{{ t('localSync') }}</h2>
        <button v-if="candidates.length" type="button" class="primary" :disabled="! selected.length || syncing || checking" @click="confirming = true">
          {{ t(syncing ? 'syncingContent' : 'syncSelected') }}
        </button>
      </div>
      <p v-if="! candidates.length" class="muted">{{ t('nothingToSync') }}</p>
      <ul v-else class="overview-list">
        <li v-for="post in candidates" :key="post.id">
          <label class="sync-post">
            <input v-model="selected" type="checkbox" :value="post.id" :disabled="syncing || checking" />
            <span>{{ byId.get(post.id)?.title || '/' + post.routePath }} <code class="muted">{{ post.contentPath }}</code></span>
            <span class="muted">{{ t(post.state === 'modified' ? 'stateModified' : 'stateUninitialized') }}</span>
          </label>
        </li>
      </ul>
    </section>

    <section v-if="validation" class="fields" aria-labelledby="validation-heading">
      <h2 id="validation-heading">{{ t('validation') }}</h2>
      <p v-if="! visibleIssues.length" class="muted">{{ t('noOtherIssues') }}</p>
      <ul v-else class="overview-list">
        <li v-for="(issue, index) in visibleIssues" :key="index" class="issue">
          <div class="actions text-row">
            <span :class="issue.severity === 'error' ? 'error' : 'muted'">{{ t(issue.severity === 'error' ? 'validationError' : 'validationWarning') }}</span>
            <strong>{{ t(issueLabels[issue.code]) }}</strong>
            <code v-if="issue.path" class="muted">{{ issue.path }}</code>
            <RouterLink v-if="issue.postId && byId.has(issue.postId)" :to="postLocation(byId.get(issue.postId)!.route.path)">{{ byId.get(issue.postId)!.title || t('openPost') }}</RouterLink>
          </div>
          <p class="muted">{{ issue.message }}</p>
        </li>
      </ul>
    </section>
    <BlogSettings :disabled="checking || syncing" />
  </div>

  <CommitDialog v-if="confirming" :title="t('syncSelected')" :custom="false" @cancel="confirming = false" @confirm="sync">
    <p>{{ t('confirmSyncSelected', { count: n(selected.length) }, selected.length) }}</p>
    <p class="muted">{{ t('syncLocalOnly') }}</p>
  </CommitDialog>
</template>

<style scoped>
.overview-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: .75rem; }
.overview-stats > div { border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; overflow-wrap: anywhere; }
.overview-stats dt { color: var(--muted); font-size: .85rem; margin-bottom: .25rem; }
.overview-stats dd { font-weight: 500; }
.overview-heading { justify-content: space-between; }
.overview-list { list-style: none; padding: 0; }
.overview-list > li { border-top: 1px solid var(--border); padding: .65rem 0; overflow-wrap: anywhere; }
.sync-post { flex-flow: row wrap; align-items: baseline; gap: .4rem .75rem; cursor: pointer; }
.sync-post input { align-self: center; }
.issue p { font-size: .875rem; margin-top: .3rem; }
</style>
