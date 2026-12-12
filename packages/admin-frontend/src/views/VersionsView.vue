<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import CommitHistory from '../components/CommitHistory.vue'
import PendingChanges from '../components/PendingChanges.vue'
import PublishChanges from '../components/PublishChanges.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const route = useRoute()
const view = computed(() => route.query.view === 'history' || route.query.view === 'publish' ? route.query.view : 'pending')
</script>

<template>
  <div class="page-heading"><h1>{{ t('versions') }}</h1></div>
  <template v-if="capabilities?.git">
    <nav :aria-label="t('versions')" class="actions version-nav">
      <RouterLink class="nav-link" :class="{ active: view === 'pending' }" :to="{ name: 'versions' }">{{ t('pendingChanges') }}</RouterLink>
      <RouterLink class="nav-link" :class="{ active: view === 'history' }" :to="{ name: 'versions', query: { view: 'history' } }">{{ t('commitHistory') }}</RouterLink>
      <RouterLink class="nav-link" :class="{ active: view === 'publish' }" :to="{ name: 'versions', query: { view: 'publish' } }">{{ t('publication') }}</RouterLink>
    </nav>
    <CommitHistory v-if="view === 'history'" />
    <template v-else-if="view === 'publish'">
      <PublishChanges v-if="capabilities.publish" />
      <i18n-t v-else keypath="publicationNotConfigured" tag="p" scope="global" class="muted">
        <template #config><code>deployment.using: git</code></template>
      </i18n-t>
    </template>
    <PendingChanges v-else />
  </template>
  <p v-else class="muted">{{ t('gitUnavailable') }}</p>
</template>

<style scoped>
.version-nav { margin-bottom: 1.25rem; padding-bottom: .5rem; border-bottom: 1px solid var(--border); }
</style>
