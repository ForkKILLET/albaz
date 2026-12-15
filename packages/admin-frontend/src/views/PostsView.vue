<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { filterPosts, postTagChoices } from '@albaz/frontend-shared/post-filters'
import PostFilters from '@albaz/frontend-shared/PostFilters.vue'
import type { ContentStatusReport, DeploymentReport, DeploymentState, PostContentState } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { postLocation } from '../post-route'
import { errorMessage } from '../api'
import AppSelect from '../components/AppSelect.vue'
import AppIcon from '../components/AppIcon.vue'
import IconButton from '../components/IconButton.vue'
import Pagination from '../components/Pagination.vue'
import ImportFileDialog from '../components/ImportFileDialog.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const { snapshot, client, capabilities, refresh, drafts } = useAdmin()
const { t, d, n, locale, describeError, message } = useAdminI18n()
const query = ref('')
const selectedTags = ref<string[]>([])
const order = ref('updated')
const statusFilter = ref('')
const page = ref(1)
const pageSize = 20
const results = useTemplateRef('results')
const status = ref<ContentStatusReport>()
const error = ref<UiMessage>()
const loading = ref(false)
const selectingImport = ref(false)
const deployment = ref<DeploymentReport>()
const deploymentError = ref<UiMessage>()
const checkingDeployment = ref(false)
const pendingPostCount = ref<number | null>(null)
const pendingPublishLabel = computed(() => pendingPostCount.value && pendingPostCount.value > 0
  ? t('pendingPublishPosts', { count: n(pendingPostCount.value) }, pendingPostCount.value) : '')
let pendingPostRequest: ReturnType<typeof client.pendingPostCount> | undefined
const allPosts = computed(() => snapshot.value?.manifest.posts ?? [])
const tagOptions = computed(() => postTagChoices(allPosts.value, locale.value))
const statusOptions = computed(() => [{ value: '', label: t('allStates') }, { value: 'clean', label: t('stateClean') }, { value: 'dirty', label: t('needsAttention') }])
const orderOptions = computed(() => [{ value: 'updated', label: t('lastUpdated') }, { value: 'created', label: t('created') }, { value: 'title', label: t('title') }])
const stateLabels = {
  clean: 'stateClean', uninitialized: 'stateUninitialized', modified: 'stateModified',
  missing: 'stateMissing', unreadable: 'stateUnreadable', 'outside-data-root': 'stateOutside',
} as const satisfies Record<PostContentState, string>
const stateText = (state?: PostContentState) => state ? t(stateLabels[state]) : '—'
const deploymentLabels = {
  published: 'deploymentPublished', changed: 'deploymentChanged', unpublished: 'deploymentUnpublished',
  'remote-only': 'deploymentRemoteOnly', unknown: 'deploymentUnknown',
} as const satisfies Record<DeploymentState, string>
const directionLabels = { 'local-newer': 'deploymentLocalNewer', 'local-older': 'deploymentLocalOlder' } as const
const deploymentWidthLabels = ['checkingDeployment', ...Object.values(deploymentLabels), ...Object.values(directionLabels)] as const
const deployed = computed(() => new Map(deployment.value?.posts.map(entry => [entry.post.id, entry.deployment])))
const deploymentLabel = (id: string) => {
  const status = deployed.value.get(id)
  return t(status?.direction ? directionLabels[status.direction] : deploymentLabels[status?.state ?? 'unknown'])
}
const countText = (key: 'postCount' | 'resultCount' | 'attentionCount', count: number) => t(key, { count: n(count) }, count)
const attentionCount = computed(() => status.value?.posts.filter(post => post.state !== 'clean').length ?? 0)
const statuses = computed(() => new Map(status.value?.posts.map(post => [post.id, post.state])))
const posts = computed(() => {
  return filterPosts(allPosts.value, query.value, selectedTags.value).filter(post =>
    ! statusFilter.value || (statusFilter.value === 'clean' ? statuses.value.get(post.id) === 'clean' : statuses.value.has(post.id) && statuses.value.get(post.id) !== 'clean'),
  ).sort((a, b) => order.value === 'title' ? a.title.localeCompare(b.title, locale.value) : Date.parse(b[order.value === 'created' ? 'createdAt' : 'updatedAt']) - Date.parse(a[order.value === 'created' ? 'createdAt' : 'updatedAt']))
})
const totalPages = computed(() => Math.max(1, Math.ceil(posts.value.length / pageSize)))
const pagePosts = computed(() => posts.value.slice((page.value - 1) * pageSize, page.value * pageSize))
watch([query, selectedTags, statusFilter, order, locale], () => { page.value = 1 })
watch(tagOptions, tags => {
  if (selectedTags.value.some(tag => ! tags.includes(tag))) selectedTags.value = selectedTags.value.filter(tag => tags.includes(tag))
})
watch(totalPages, pages => { page.value = Math.min(page.value, pages) })
const goToPage = async (next: number) => {
  page.value = next
  await nextTick()
  results.value?.scrollIntoView({ block: 'start' })
  results.value?.focus({ preventScroll: true })
}

const load = async (reload = false) => {
  loading.value = true
  error.value = undefined
  try {
    await refresh()
    void drafts.refresh().catch(() => {})
    if (capabilities.value?.deployment) void loadDeployment(reload)
    void loadPendingPostCount(reload)
    status.value = await client.status()
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const loadPendingPostCount = async (reload: boolean) => {
  pendingPostCount.value = null
  const request = pendingPostRequest = capabilities.value?.publish ? client.pendingPostCount(reload) : undefined
  if (! request) return
  try {
    const { count } = await request
    if (request === pendingPostRequest) pendingPostCount.value = count
  }
  catch { /* A check failure leaves the optional count unknown. */ }
}

const loadDeployment = async (reload: boolean) => {
  checkingDeployment.value = true
  deployment.value = undefined
  deploymentError.value = undefined
  try {
    const report = await client.deployment(reload)
    deployment.value = report
    if (report.error) deploymentError.value = message('deploymentUnavailable', {}, report.error)
  }
  catch (cause) { deploymentError.value = message('deploymentUnavailable', {}, errorMessage(cause)) }
  finally { checkingDeployment.value = false }
}
onMounted(load)
</script>

<template>
  <div class="page-heading">
    <div>
      <h1>{{ t('posts') }}</h1>
      <p class="muted">{{ countText('postCount', allPosts.length) }}<template v-if="status"> · {{ status.clean ? t('synchronized') : countText('attentionCount', attentionCount) }}</template></p>
    </div>
    <div class="actions">
      <IconButton icon="sync" :label="t('refresh')" :disabled="loading || checkingDeployment" @click="load(true)" />
      <span role="status" class="pending-publish-status">{{ pendingPublishLabel }}</span>
      <RouterLink v-if="pendingPostCount && pendingPostCount > 0" class="button" :aria-label="pendingPublishLabel"
        :to="{ name: 'versions', query: { view: 'publish' } }">
        {{ t('pendingPublishShort') }} <span class="count-badge">{{ n(pendingPostCount) }}</span>
      </RouterLink>
      <button type="button" @click="selectingImport = true">{{ t('importFile') }}</button>
      <RouterLink class="button primary new-post" to="/new" :title="drafts.has() ? t('draftBadge') : undefined">
        <span v-if="drafts.has()" class="unsaved-dot unsaved-dot-corner" aria-hidden="true"></span><AppIcon name="plus" />{{ t('newPost') }}
      </RouterLink>
    </div>
  </div>
  <ImportFileDialog v-if="selectingImport" @close="selectingImport = false" />
  <p v-if="error" class="error" role="alert">{{ error() }}</p>
  <p v-if="deploymentError" class="error" role="status">{{ deploymentError() }}</p>
  <div class="filters">
    <PostFilters v-model:search="query" v-model:tags="selectedTags" :choices="tagOptions" :locale="locale"
      :labels="{ search: t('search'), searchPlaceholder: t('searchPlaceholder'), tags: t('tags'), placeholder: t('filterByTag'),
        remove: tag => t('removeTag', { tag }), suggestions: t('tagSuggestions'), noMatches: t('noMatchingTags'), clear: t('clearTagFilters') }" />
    <AppSelect v-model="statusFilter" :label="t('localContent')" :options="statusOptions" :disabled="! status" />
    <AppSelect v-model="order" :label="t('sortBy')" :options="orderOptions" />
  </div>
  <p ref="results" class="muted results-count" role="status" tabindex="-1">
    {{ loading ? t('refreshing') : countText('resultCount', posts.length) }}
    <template v-if="deployment && ! deploymentError"> · {{ t('deploymentCheckedAt', { date: d(new Date(deployment.checkedAt), 'datetime') }) }}</template>
  </p>
  <div class="table-wrap" v-if="posts.length">
    <table class="post-table">
      <thead>
        <tr>
          <th>{{ t('titleRoute') }}</th>
          <th>{{ t('tags') }}</th>
          <th>{{ t('updated') }}</th>
          <th>{{ t('localContent') }}</th>
          <th v-if="capabilities?.deployment">
            <span class="deployment-heading">
              <span>{{ t('deploymentStatus') }}</span>
              <span v-for="label in deploymentWidthLabels" :key="label" class="content-state deployment-sizing" aria-hidden="true">{{ t(label) }}</span>
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="post in pagePosts" :key="post.id">
          <td class="article-cell">
            <RouterLink :to="postLocation(post.route.path)" class="article-title" :title="drafts.has(post.id) ? t('draftBadge') : undefined">
              <span v-if="drafts.has(post.id)" class="unsaved-dot" aria-hidden="true"></span>{{ post.title || t('untitled') }}
            </RouterLink>
            <p class="muted summary" v-if="post.summary">{{ post.summary }}</p>
            <code class="muted route-path">/{{ post.route.path }}</code>
          </td>
          <td><div class="tags"><span v-for="(value, index) in post.tags" :key="index" class="tag">{{ value }}</span><span v-if="! post.tags.length" class="muted">—</span></div></td>
          <td class="date-cell" :data-column-label="t('updated')"><time :datetime="post.updatedAt">{{ d(new Date(post.updatedAt), 'date') }}</time></td>
          <td :data-column-label="t('localContent')"><span class="content-state" :class="statuses.get(post.id) === 'clean' ? 'clean' : 'muted'">{{ stateText(statuses.get(post.id)) }}</span></td>
          <td v-if="capabilities?.deployment" :data-column-label="t('deploymentStatus')">
            <RouterLink v-if="! checkingDeployment && deployed.get(post.id)?.state === 'changed'" class="content-state" :to="postLocation(post.route.path, 'deployed-post')">{{ deploymentLabel(post.id) }}</RouterLink>
            <span v-else class="content-state" :class="deployed.get(post.id)?.state === 'published' ? 'clean' : 'muted'">{{ checkingDeployment ? t('checkingDeployment') : deploymentLabel(post.id) }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else-if="! loading" class="empty">{{ t(allPosts.length ? 'noMatches' : 'noPosts') }}</p>
  <Pagination :page="page" :total="totalPages" :has-next="page < totalPages" @change="goToPage" />
</template>

<style scoped>
.filters { display: grid; grid-template-columns: repeat(2, minmax(0, 2fr)) repeat(2, minmax(0, 1fr)); align-items: start; gap: .75rem; margin-bottom: .75rem; }
@media (max-width: 72rem) { .filters { grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); } }
@media (max-width: 38rem) { .filters { grid-template-columns: minmax(0, 1fr); } }
/* Keep the table's intrinsic column width independent of the current result. */
.deployment-heading { display: inline-grid; }
.deployment-heading > span { grid-area: 1 / 1; }
.deployment-sizing { font-weight: 500; visibility: hidden; }
.results-count { scroll-margin-block-start: 4.5rem; }
.new-post { position: relative; }
.pending-publish-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
