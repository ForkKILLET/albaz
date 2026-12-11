<script setup lang="ts">
import { provide, shallowRef, onMounted } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import type { AdminCapabilities } from '@albaz/schema'
import type { AdminClient } from '../api'
import { errorMessage } from '../api'
import { adminContext } from '../context'

const props = defineProps<{ client: AdminClient }>()
const route = useRoute()
const snapshot = shallowRef<BlogSnapshot | null>(null)
const capabilities = shallowRef<AdminCapabilities | null>(null)
const notice = shallowRef('')
const error = shallowRef('')
const loading = shallowRef(true)

const refresh = async () => {
  const [next, nextCapabilities] = await Promise.all([props.client.snapshot(), props.client.capabilities()])
  snapshot.value = next
  capabilities.value = nextCapabilities
}

const load = async () => {
  loading.value = true
  error.value = ''
  try { await refresh() }
  catch (cause) { error.value = errorMessage(cause) }
  finally { loading.value = false }
}

provide(adminContext, { client: props.client, snapshot, capabilities, refresh, notice })
onMounted(load)
</script>

<template>
  <div class="workspace">
    <header class="workspace-header">
      <nav class="crumb" aria-label="Breadcrumb">
        <RouterLink to="/">~</RouterLink><span>/</span>
        <RouterLink to="/">admin</RouterLink>
        <template v-if="route.name !== 'posts'"><span>/</span><span>{{ route.name === 'create' ? 'new' : 'edit' }}</span></template>
      </nav>
      <div class="blog-name">{{ snapshot?.manifest.blog.title ?? 'Albaz Admin' }}</div>
      <span class="session-indicator"><span class="status-dot"></span> Local session</span>
    </header>
    <main class="workspace-main">
      <aside class="sidebar">
        <nav aria-label="Admin navigation">
          <RouterLink to="/" class="nav-link" :class="{ active: route.name === 'posts' || route.name === 'edit' }">Posts <span v-if="snapshot" class="count">{{ snapshot.manifest.posts.length }}</span></RouterLink>
          <RouterLink to="/new" class="nav-link" :class="{ active: route.name === 'create' }">New post</RouterLink>
        </nav>
        <div class="sidebar-info muted">
          <span>Albaz Admin</span>
          <span v-if="capabilities?.git">Git · {{ capabilities.autoCommit ? 'Auto-commit' : 'Manual commit' }}</span>
          <span v-else>Local data</span>
        </div>
      </aside>
      <section class="page">
        <div v-if="notice" class="notice" role="status">{{ notice }} <button class="text-button" @click="notice = ''">Dismiss</button></div>
        <div v-if="loading" role="status">Loading…</div>
        <div v-else-if="error" class="fields">
          <p role="alert" class="error">{{ error }}</p>
          <button @click="load">Retry</button>
        </div>
        <RouterView v-else :key="route.fullPath" />
      </section>
    </main>
  </div>
</template>
