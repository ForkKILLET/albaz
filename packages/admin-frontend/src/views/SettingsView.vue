<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import BlogSettings from '../components/BlogSettings.vue'
import DeploymentSettings from '../components/DeploymentSettings.vue'
import ProjectSettings from '../components/ProjectSettings.vue'
import GitSettings from '../components/GitSettings.vue'
import TypstSettings from '../components/TypstSettings.vue'
import SessionSettings from '../components/SessionSettings.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const route = useRoute()
const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const projectTabs = [
  { view: 'project', label: 'settingsProject', panel: ProjectSettings },
  { view: 'git', label: 'settingsGit', panel: GitSettings },
  { view: 'typst', label: 'settingsTypst', panel: TypstSettings },
  { view: 'deployment', label: 'settingsDeployment', panel: DeploymentSettings },
] as const
const tabs = computed(() => [
  { view: 'blog', label: 'settingsBlog' },
  ...projectTabs.filter(tab => capabilities.value?.projectSettings || (tab.view === 'git' && capabilities.value?.git)),
  { view: 'session', label: 'settingsSession', panel: SessionSettings },
] as const)
const selected = computed(() => tabs.value.find(tab => tab.view === route.query.view) ?? tabs.value[0])
const dirty = ref(false)
</script>

<template>
  <div class="page-heading">
    <h1><span v-if="dirty" class="unsaved-dot" :title="t('unsaved')"></span>{{ t('settings') }}</h1>
    <div v-if="selected.view === 'blog'" id="blog-actions" class="actions"></div>
  </div>
  <nav :aria-label="t('settings')" class="section-tabs">
    <RouterLink v-for="tab in tabs" :key="tab.view" :to="{ name: 'settings', query: tab.view === 'blog' ? {} : { view: tab.view } }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="selected.view === tab.view ? 'page' : undefined" @click="navigate">
        <span v-if="tab.view === 'blog' && dirty" class="unsaved-dot unsaved-dot-corner" :title="t('unsaved')"></span>{{ t(tab.label) }}
      </a>
    </RouterLink>
  </nav>
  <BlogSettings v-if="selected.view === 'blog'" @dirty="dirty = $event" />
  <component v-else :is="selected.panel" />
</template>

<style scoped>
.page-heading { position: relative; }
</style>
