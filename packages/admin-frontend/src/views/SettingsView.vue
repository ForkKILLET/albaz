<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import BlogSettings from '../components/BlogSettings.vue'
import DeploymentSettings from '../components/DeploymentSettings.vue'
import ProjectSettings from '../components/ProjectSettings.vue'
import GitSettings from '../components/GitSettings.vue'
import TypstSettings from '../components/TypstSettings.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const route = useRoute()
const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const tabs = [
  { view: 'blog', label: 'settingsBlog', panel: BlogSettings },
  { view: 'project', label: 'settingsProject', panel: ProjectSettings },
  { view: 'git', label: 'settingsGit', panel: GitSettings },
  { view: 'typst', label: 'settingsTypst', panel: TypstSettings },
  { view: 'deployment', label: 'settingsDeployment', panel: DeploymentSettings },
] as const
const selected = computed(() => (capabilities.value?.projectSettings && tabs.find(tab => tab.view === route.query.view)) || tabs[0])
</script>

<template>
  <div class="page-heading"><h1>{{ t('settings') }}</h1></div>
  <nav v-if="capabilities?.projectSettings" :aria-label="t('settings')" class="section-tabs">
    <RouterLink v-for="tab in tabs" :key="tab.view" :to="{ name: 'settings', query: tab.view === 'blog' ? {} : { view: tab.view } }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="selected.view === tab.view ? 'page' : undefined" @click="navigate">{{ t(tab.label) }}</a>
    </RouterLink>
  </nav>
  <component :is="selected.panel" />
</template>
