<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ContentStatusReport, PostContentState } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import AppSelect from '../components/AppSelect.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const { snapshot, client, refresh } = useAdmin()
const { t, d, n, locale, describeError } = useAdminI18n()
const query = ref('')
const tag = ref('')
const order = ref('updated')
const statusFilter = ref('')
const status = ref<ContentStatusReport>()
const error = ref<UiMessage>()
const loading = ref(false)
const allPosts = computed(() => snapshot.value?.manifest.posts ?? [])
const tagOptions = computed(() => [
  { value: '', label: t('allTags') },
  ...[...new Set(allPosts.value.flatMap(post => post.tags))].filter(Boolean).sort((a, b) => a.localeCompare(b, locale.value)).map(value => ({ value, label: value })),
])
const statusOptions = computed(() => [{ value: '', label: t('allStates') }, { value: 'clean', label: t('stateClean') }, { value: 'dirty', label: t('needsAttention') }])
const orderOptions = computed(() => [{ value: 'updated', label: t('lastUpdated') }, { value: 'created', label: t('created') }, { value: 'title', label: t('title') }])
const stateLabels = {
  clean: 'stateClean', uninitialized: 'stateUninitialized', modified: 'stateModified',
  missing: 'stateMissing', unreadable: 'stateUnreadable', 'outside-data-root': 'stateOutside',
} as const satisfies Record<PostContentState, string>
const stateText = (state?: PostContentState) => state ? t(stateLabels[state]) : '—'
const countText = (key: 'postCount' | 'resultCount' | 'attentionCount', count: number) => t(key, { count: n(count) }, count)
const attentionCount = computed(() => status.value?.posts.filter(post => post.state !== 'clean').length ?? 0)
const statuses = computed(() => new Map(status.value?.posts.map(post => [post.id, post.state])))
const posts = computed(() => {
  const search = query.value.trim().toLocaleLowerCase()
  return allPosts.value.filter(post =>
    (! search || [post.title, post.summary, post.route.path, post.content.path, ...post.tags].some(value => value.toLocaleLowerCase().includes(search)))
    && (! tag.value || post.tags.includes(tag.value))
    && (! statusFilter.value || (statusFilter.value === 'clean' ? statuses.value.get(post.id) === 'clean' : statuses.value.has(post.id) && statuses.value.get(post.id) !== 'clean')),
  ).sort((a, b) => order.value === 'title' ? a.title.localeCompare(b.title, locale.value) : Date.parse(b[order.value === 'created' ? 'createdAt' : 'updatedAt']) - Date.parse(a[order.value === 'created' ? 'createdAt' : 'updatedAt']))
})

const load = async () => {
  loading.value = true
  error.value = undefined
  try {
    await refresh()
    status.value = await client.status()
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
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
      <button :disabled="loading" @click="load">{{ t('refresh') }}</button>
      <RouterLink class="button primary" to="/new">+ {{ t('newPost') }}</RouterLink>
    </div>
  </div>
  <p v-if="error" class="error" role="alert">{{ error() }}</p>
  <div class="filters">
    <label class="search-field">{{ t('search') }} <input v-model="query" type="search" :placeholder="t('searchPlaceholder')" /></label>
    <AppSelect v-model="tag" :label="t('tag')" :options="tagOptions" />
    <AppSelect v-model="statusFilter" :label="t('content')" :options="statusOptions" :disabled="! status" />
    <AppSelect v-model="order" :label="t('sortBy')" :options="orderOptions" />
  </div>
  <p class="muted results-count" role="status">{{ loading ? t('refreshing') : countText('resultCount', posts.length) }}</p>
  <div class="table-wrap" v-if="posts.length">
    <table class="post-table">
      <thead><tr><th>{{ t('titleRoute') }}</th><th>{{ t('tags') }}</th><th>{{ t('updated') }}</th><th>{{ t('content') }}</th></tr></thead>
      <tbody>
        <tr v-for="post in posts" :key="post.id">
          <td class="article-cell">
            <RouterLink :to="{ name: 'edit', params: { id: post.id } }" class="article-title">{{ post.title || t('untitled') }}</RouterLink>
            <p class="muted summary" v-if="post.summary">{{ post.summary }}</p>
            <code class="muted route-path">/{{ post.route.path }}</code>
          </td>
          <td><div class="tags"><span v-for="(value, index) in post.tags" :key="index" class="tag">{{ value }}</span><span v-if="! post.tags.length" class="muted">—</span></div></td>
          <td class="date-cell" :data-column-label="t('updated')"><time :datetime="post.updatedAt">{{ d(new Date(post.updatedAt), 'date') }}</time></td>
          <td :data-column-label="t('content')"><span class="content-state" :class="statuses.get(post.id) === 'clean' ? 'clean' : 'muted'">{{ stateText(statuses.get(post.id)) }}</span></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else-if="! loading" class="empty">{{ t(allPosts.length ? 'noMatches' : 'noPosts') }}</p>
</template>
