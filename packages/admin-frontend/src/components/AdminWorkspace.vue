<script setup lang="ts">
import { computed, provide, ref, shallowRef, onMounted, onUnmounted, useTemplateRef, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import type { BlogSnapshot } from '@albaz/admin-core/models'
import type { AdminCapabilities } from '@albaz/schema'
import type { AdminClient } from '../api'
import { adminContext } from '../context'
import { createDraftStore } from '../drafts'
import { usePaneSize } from '../pane-size'
import LanguageSwitch from './LanguageSwitch.vue'
import IconButton from './IconButton.vue'
import AdminToast from './AdminToast.vue'
import PaneDivider from './PaneDivider.vue'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ client: AdminClient }>()
const { t, n, describeError } = useAdminI18n()
const route = useRoute()
const sessionSettings = computed(() => route.name === 'settings' && route.query.view === 'session')
const postSegments = computed(() => route.name === 'edit' || route.name === 'deployed-post' ? route.params.routePath as string[] : [])
const section = computed(() => {
  switch (route.name) {
    case 'file': return route.query.from === 'workspace' ? 'versions' : 'settings'
    case 'versions': return 'versions'
    case 'overview': return 'overview'
    case 'settings': return 'settings'
    default: return 'posts'
  }
})
const snapshot = shallowRef<BlogSnapshot | null>(null)
const capabilities = shallowRef<AdminCapabilities | null>(null)
const notice = shallowRef<UiMessage>()
const toast = shallowRef<UiMessage>()
const toastTarget = shallowRef<HTMLElement>()
const error = shallowRef<UiMessage>()
const loading = shallowRef(true)
const header = useTemplateRef('header')
const pastHeader = ref(false)
let headerObserver: IntersectionObserver | undefined
const backToTop = () => {
  header.value?.focus({ preventScroll: true })
  window.scrollTo({ top: 0, behavior: 'instant' })
}

const preference = (name: string, fallback: () => boolean) => {
  const key = computed(() => capabilities.value && `albaz.admin.${capabilities.value.workspaceId}.${name}`)
  const value = ref<boolean>()
  watch(key, key => {
    const saved = key ? localStorage.getItem(key) : null
    value.value = saved === null ? undefined : saved === 'true'
  }, { flush: 'sync' })
  return computed({
    get: () => value.value ?? fallback(),
    set: next => {
      value.value = next
      if (key.value) localStorage.setItem(key.value, String(next))
    },
  })
}
const commitOnSave = preference('commitOnSave', () => capabilities.value?.autoCommit ?? false)
const customCommitMessage = preference('customCommitMessage', () => false)
const sidebarCollapsed = preference('sidebarCollapsed', () => false)
const { size: sidebarWidth, bounds: sidebarBounds, remember: rememberSidebarWidth } = usePaneSize('sidebarWidth', 192, 144, 320)
const editorPreference = <T extends string>(name: string, options: readonly T[], fallback: T | undefined) => {
  const key = `albaz.admin.editor.${name}`
  const initial = localStorage.getItem(key)
  const value = ref<T | undefined>(options.find(option => option === initial) ?? fallback)
  watch(value, next => { if (next) localStorage.setItem(key, next) }, { flush: 'sync' })
  return value
}
const editorLayout = editorPreference('layout', ['source', 'preview', 'split'] as const, undefined)
const renderer = editorPreference('typstRenderer', ['html', 'svg'] as const, 'html')
const typstRenderer = computed({ get: () => renderer.value ?? 'html', set: value => { renderer.value = value } })

const refresh = async () => {
  const [next, nextCapabilities] = await Promise.allSettled([props.client.snapshot(), props.client.capabilities()])
  if (nextCapabilities.status === 'rejected') throw nextCapabilities.reason
  capabilities.value = nextCapabilities.value
  snapshot.value = next.status === 'fulfilled' ? next.value : null
  error.value = next.status === 'rejected' ? describeError(next.reason) : undefined
  if (next.status === 'rejected') throw next.reason
}

const load = async () => {
  loading.value = true
  error.value = undefined
  try { await refresh() }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const drafts = createDraftStore(() => capabilities.value?.workspaceId, props.client)
provide(adminContext, { client: props.client, snapshot, capabilities, commitOnSave, customCommitMessage, editorLayout, typstRenderer, drafts, refresh, notice, toast, toastTarget })
onMounted(() => {
  void load()
  headerObserver = new IntersectionObserver(([entry]) => { pastHeader.value = entry!.boundingClientRect.bottom <= 0 })
  headerObserver.observe(header.value!)
})
onUnmounted(() => headerObserver?.disconnect())
</script>

<template>
  <div class="workspace">
    <header ref="header" class="workspace-header" tabindex="-1">
      <nav class="crumb" :aria-label="t('breadcrumb')">
        <RouterLink to="/">~</RouterLink><span>/</span>
        <RouterLink to="/">{{ t('admin') }}</RouterLink>
        <template v-if="postSegments.length">
          <span>/</span><RouterLink to="/">{{ t('posts') }}</RouterLink>
          <template v-for="(segment, index) in postSegments" :key="index">
            <span>/</span><span :aria-current="index === postSegments.length - 1 && route.name === 'edit' ? 'page' : undefined">{{ segment }}</span>
          </template>
          <template v-if="route.name === 'deployed-post'"><span>/</span><span aria-current="page">{{ t('deploymentStatus') }}</span></template>
        </template>
        <template v-else-if="route.name !== 'posts'"><span>/</span><span aria-current="page">{{ t(route.name === 'import' ? 'importPost' : section === 'posts' ? 'newCrumb' : section) }}</span></template>
      </nav>
      <div class="actions header-actions">
        <RouterLink class="session-indicator" :to="{ name: 'settings', query: { view: 'session' } }">
          <span class="status-dot"></span>{{ t('localSession') }}
        </RouterLink>
        <LanguageSwitch />
      </div>
    </header>
    <main class="workspace-main" :class="{ 'sidebar-collapsed': sidebarCollapsed }" :style="{ '--sidebar-width': `${sidebarWidth}px` }">
      <aside class="sidebar">
        <PaneDivider v-if="! sidebarCollapsed" v-model="sidebarWidth" v-bind="sidebarBounds" class="sidebar-resize"
          unit="px" controls="admin-sidebar" click-to-resize :label="t('resizeSidebar')" @settled="rememberSidebarWidth" />
        <div class="sidebar-edge">
          <IconButton class="sidebar-toggle" :icon="sidebarCollapsed ? 'chevron-right' : 'chevron-left'"
            :label="t(sidebarCollapsed ? 'expandSidebar' : 'collapseSidebar')"
            :aria-expanded="! sidebarCollapsed" aria-controls="admin-sidebar" @click="sidebarCollapsed = ! sidebarCollapsed" />
        </div>
        <nav id="admin-sidebar" :aria-label="t('adminNavigation')">
          <RouterLink to="/overview" class="nav-link" active-class="active">{{ t('overview') }}</RouterLink>
          <RouterLink to="/" class="nav-link" :class="{ active: section === 'posts' }">{{ t('posts') }} <span v-if="snapshot" class="count-badge">{{ n(snapshot.manifest.posts.length) }}</span></RouterLink>
          <RouterLink v-if="capabilities?.git || capabilities?.projectSettings" to="/versions" class="nav-link" :class="{ active: section === 'versions' }">{{ t('versions') }}</RouterLink>
          <RouterLink :to="{ name: 'settings' }" class="nav-link" :class="{ active: section === 'settings' }">{{ t('settings') }}</RouterLink>
        </nav>
      </aside>
      <section class="page">
        <slot name="session-feedback" />
        <div v-if="notice" class="notice">
          <span role="status">{{ notice() }}</span>
          <IconButton icon="x" :label="t('dismiss')" @click="notice = undefined" />
        </div>
        <div v-if="loading" role="status">{{ t('loading') }}</div>
        <div v-else-if="error && ! sessionSettings && (route.name !== 'overview' || ! capabilities)" class="fields">
          <p role="alert" class="error">{{ error() }}</p>
          <button @click="load">{{ t('retry') }}</button>
        </div>
        <RouterView v-else :key="route.fullPath" />
      </section>
    </main>
    <IconButton v-if="pastHeader" class="back-to-top" icon="arrow-up" :label="t('backToTop')" @click="backToTop" />
    <Teleport :to="toastTarget ?? 'body'">
      <AdminToast v-model="toast" :above-back-to-top="pastHeader && ! toastTarget" />
    </Teleport>
  </div>
</template>
