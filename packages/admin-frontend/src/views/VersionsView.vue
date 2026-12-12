<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import CommitHistory from '../components/CommitHistory.vue'
import PendingChanges from '../components/PendingChanges.vue'
import PublishChanges from '../components/PublishChanges.vue'
import DeploymentSettings from '../components/DeploymentSettings.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const route = useRoute()
const view = computed(() => route.query.view === 'history' || route.query.view === 'publish' ? route.query.view : 'pending')
const publicationKey = ref(0)
</script>

<template>
  <div class="page-heading"><h1>{{ t('versions') }}</h1></div>
  <template v-if="capabilities?.git || capabilities?.deploymentSettings">
    <nav :aria-label="t('versions')" class="actions version-nav">
      <RouterLink v-if="capabilities.git" class="nav-link" :class="{ active: view === 'pending' }" :to="{ name: 'versions' }">{{ t('pendingChanges') }}</RouterLink>
      <RouterLink v-if="capabilities.git" class="nav-link" :class="{ active: view === 'history' }" :to="{ name: 'versions', query: { view: 'history' } }">{{ t('commitHistory') }}</RouterLink>
      <RouterLink class="nav-link" :class="{ active: view === 'publish' }" :to="{ name: 'versions', query: { view: 'publish' } }">{{ t('publication') }}</RouterLink>
    </nav>
    <CommitHistory v-if="view === 'history' && capabilities.git" />
    <template v-else-if="view === 'publish' || ! capabilities.git">
      <DeploymentSettings v-if="capabilities.deploymentSettings" @saved="publicationKey++" />
      <PublishChanges v-if="capabilities.publish" :key="publicationKey" />
      <i18n-t v-else-if="! capabilities.deploymentSettings" keypath="publicationNotConfigured" tag="p" scope="global" class="muted">
        <template #config><code>deployment.using: git</code></template>
      </i18n-t>
      <p v-if="! capabilities.git" class="muted">{{ t('gitUnavailable') }}</p>
    </template>
    <PendingChanges v-else />
  </template>
  <p v-else class="muted">{{ t('gitUnavailable') }}</p>
</template>

<style scoped>
.version-nav { margin-bottom: 1.25rem; padding-bottom: .5rem; border-bottom: 1px solid var(--border); }
</style>
