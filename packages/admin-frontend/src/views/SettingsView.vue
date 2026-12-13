<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import BlogSettings from '../components/BlogSettings.vue'
import DeploymentSettings from '../components/DeploymentSettings.vue'
import ProjectSettings from '../components/ProjectSettings.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const route = useRoute()
const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const view = computed(() => capabilities.value?.projectSettings && (route.query.view === 'project' || route.query.view === 'deployment') ? route.query.view : 'blog')
</script>

<template>
  <div class="page-heading"><h1>{{ t('settings') }}</h1></div>
  <nav v-if="capabilities?.projectSettings" :aria-label="t('settings')" class="section-tabs">
    <RouterLink :to="{ name: 'settings' }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="view === 'blog' ? 'page' : undefined" @click="navigate">{{ t('settingsBlog') }}</a>
    </RouterLink>
    <RouterLink :to="{ name: 'settings', query: { view: 'project' } }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="view === 'project' ? 'page' : undefined" @click="navigate">{{ t('settingsProject') }}</a>
    </RouterLink>
    <RouterLink :to="{ name: 'settings', query: { view: 'deployment' } }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="view === 'deployment' ? 'page' : undefined" @click="navigate">{{ t('settingsDeployment') }}</a>
    </RouterLink>
  </nav>
  <DeploymentSettings v-if="view === 'deployment'" />
  <ProjectSettings v-else-if="view === 'project'" />
  <BlogSettings v-else />
</template>
