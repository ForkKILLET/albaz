<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ContentStatusReport } from '@albaz/admin-core/models'
import { errorMessage } from '../api'
import { useAdmin } from '../context'
import AppSelect from '../components/AppSelect.vue'

const { snapshot, client, refresh } = useAdmin()
const query = ref('')
const tag = ref('')
const order = ref('updated')
const statusFilter = ref('')
const status = ref<ContentStatusReport>()
const error = ref('')
const loading = ref(false)
const allPosts = computed(() => snapshot.value?.manifest.posts ?? [])
const tagOptions = computed(() => [
  { value: '', label: 'All tags' },
  ...[...new Set(allPosts.value.flatMap(post => post.tags))].filter(Boolean).sort((a, b) => a.localeCompare(b)).map(value => ({ value, label: value })),
])
const statusOptions = [{ value: '', label: 'All states' }, { value: 'clean', label: 'Synchronized' }, { value: 'dirty', label: 'Needs attention' }]
const orderOptions = [{ value: 'updated', label: 'Last updated' }, { value: 'created', label: 'Created' }, { value: 'title', label: 'Title' }]
const statuses = computed(() => new Map(status.value?.posts.map(post => [post.id, post.state])))
const posts = computed(() => {
  const search = query.value.trim().toLocaleLowerCase()
  return allPosts.value.filter(post =>
    (! search || [post.title, post.summary, post.route.path, post.content.path, ...post.tags].some(value => value.toLocaleLowerCase().includes(search)))
    && (! tag.value || post.tags.includes(tag.value))
    && (! statusFilter.value || (statusFilter.value === 'clean' ? statuses.value.get(post.id) === 'clean' : statuses.value.has(post.id) && statuses.value.get(post.id) !== 'clean')),
  ).sort((a, b) => order.value === 'title' ? a.title.localeCompare(b.title) : Date.parse(b[order.value === 'created' ? 'createdAt' : 'updatedAt']) - Date.parse(a[order.value === 'created' ? 'createdAt' : 'updatedAt']))
})

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    await refresh()
    status.value = await client.status()
  }
  catch (cause) { error.value = errorMessage(cause) }
  finally { loading.value = false }
}
onMounted(load)
</script>

<template>
  <div class="page-heading">
    <div>
      <h1>Posts</h1>
      <p class="muted">{{ allPosts.length }} {{ allPosts.length === 1 ? 'post' : 'posts' }}<template v-if="status"> · {{ status.clean ? 'All content synchronized' : status.posts.filter(post => post.state !== 'clean').length + ' require attention' }}</template></p>
    </div>
    <div class="actions">
      <button :disabled="loading" @click="load">Refresh</button>
      <RouterLink class="button primary" to="/new">+ New post</RouterLink>
    </div>
  </div>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <div class="filters">
    <label class="search-field">Search <input v-model="query" type="search" placeholder="Title, path or tag" /></label>
    <AppSelect v-model="tag" label="Tag" :options="tagOptions" />
    <AppSelect v-model="statusFilter" label="Content" :options="statusOptions" :disabled="! status" />
    <AppSelect v-model="order" label="Sort by" :options="orderOptions" />
  </div>
  <p class="muted results-count" role="status">{{ loading ? 'Refreshing…' : posts.length + (posts.length === 1 ? ' result' : ' results') }}</p>
  <div class="table-wrap" v-if="posts.length">
    <table class="post-table">
      <thead><tr><th>Title / route</th><th>Tags</th><th>Updated</th><th>Content</th></tr></thead>
      <tbody>
        <tr v-for="post in posts" :key="post.id">
          <td class="article-cell">
            <RouterLink :to="{ name: 'edit', params: { id: post.id } }" class="article-title">{{ post.title || '(Untitled)' }}</RouterLink>
            <p class="muted summary" v-if="post.summary">{{ post.summary }}</p>
            <code class="muted route-path">/{{ post.route.path }}</code>
          </td>
          <td><div class="tags"><span v-for="(value, index) in post.tags" :key="index" class="tag">{{ value }}</span><span v-if="! post.tags.length" class="muted">—</span></div></td>
          <td class="date-cell"><time :datetime="post.updatedAt">{{ new Date(post.updatedAt).toLocaleDateString() }}</time></td>
          <td><span class="content-state" :class="statuses.get(post.id) === 'clean' ? 'clean' : 'muted'">{{ statuses.get(post.id) ?? '—' }}</span></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else-if="! loading" class="empty">{{ allPosts.length ? 'No posts match these filters.' : 'No posts yet. Create your first post.' }}</p>
</template>
