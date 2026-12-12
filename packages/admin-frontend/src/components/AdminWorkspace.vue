<script setup lang="ts">
import { provide, shallowRef, onMounted } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import type { AdminCapabilities } from '@albaz/schema'
import type { AdminClient } from '../api'
import { adminContext } from '../context'
import LanguageSwitch from './LanguageSwitch.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ client: AdminClient }>()
const { t, n, describeError } = useAdminI18n()
const route = useRoute()
const snapshot = shallowRef<BlogSnapshot | null>(null)
const capabilities = shallowRef<AdminCapabilities | null>(null)
const notice = shallowRef<UiMessage>()
const error = shallowRef<UiMessage>()
const loading = shallowRef(true)

const refresh = async () => {
  const [next, nextCapabilities] = await Promise.all([props.client.snapshot(), props.client.capabilities()])
  snapshot.value = next
  capabilities.value = nextCapabilities
}

const load = async () => {
  loading.value = true
  error.value = undefined
  try { await refresh() }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

provide(adminContext, { client: props.client, snapshot, capabilities, refresh, notice })
onMounted(load)
</script>

<template>
  <div class="workspace">
    <header class="workspace-header">
      <nav class="crumb" :aria-label="t('breadcrumb')">
        <RouterLink to="/">~</RouterLink><span>/</span>
        <RouterLink to="/">{{ t('admin') }}</RouterLink>
        <template v-if="route.name !== 'posts'"><span>/</span><span>{{ t(route.name === 'create' ? 'newCrumb' : 'editCrumb') }}</span></template>
      </nav>
      <div class="actions header-actions">
        <span class="session-indicator"><span class="status-dot"></span>{{ t('localSession') }}</span>
        <LanguageSwitch />
      </div>
    </header>
    <main class="workspace-main">
      <aside class="sidebar">
        <nav :aria-label="t('adminNavigation')">
          <RouterLink to="/" class="nav-link active">{{ t('posts') }} <span v-if="snapshot" class="count">{{ n(snapshot.manifest.posts.length) }}</span></RouterLink>
        </nav>
      </aside>
      <section class="page">
        <div v-if="notice" class="notice" role="status">{{ notice() }} <button class="text-button" @click="notice = undefined">{{ t('dismiss') }}</button></div>
        <div v-if="loading" role="status">{{ t('loading') }}</div>
        <div v-else-if="error" class="fields">
          <p role="alert" class="error">{{ error() }}</p>
          <button @click="load">{{ t('retry') }}</button>
        </div>
        <RouterView v-else :key="route.fullPath" />
      </section>
    </main>
  </div>
</template>
