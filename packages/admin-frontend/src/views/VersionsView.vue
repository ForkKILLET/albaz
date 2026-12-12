<script setup lang="ts">
import { useRoute } from 'vue-router'
import CommitHistory from '../components/CommitHistory.vue'
import PendingChanges from '../components/PendingChanges.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const route = useRoute()
</script>

<template>
  <div class="page-heading"><h1>{{ t('versions') }}</h1></div>
  <template v-if="capabilities?.git">
    <nav :aria-label="t('versions')" class="actions version-nav">
      <RouterLink class="nav-link" :class="{ active: route.query.view !== 'history' }" :to="{ name: 'versions' }">{{ t('pendingChanges') }}</RouterLink>
      <RouterLink class="nav-link" :class="{ active: route.query.view === 'history' }" :to="{ name: 'versions', query: { view: 'history' } }">{{ t('commitHistory') }}</RouterLink>
    </nav>
    <CommitHistory v-if="route.query.view === 'history'" />
    <PendingChanges v-else />
  </template>
  <p v-else class="muted">{{ t('gitUnavailable') }}</p>
</template>

<style scoped>
.version-nav { margin-bottom: 1.25rem; padding-bottom: .5rem; border-bottom: 1px solid var(--border); }
</style>
