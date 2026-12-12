<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import BlogSettings from '../components/BlogSettings.vue'
import DeploymentSettings from '../components/DeploymentSettings.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const route = useRoute()
const { capabilities } = useAdmin()
const { t } = useAdminI18n()
const deployment = computed(() => route.query.view === 'deployment' && !! capabilities.value?.deploymentSettings)
</script>

<template>
  <div class="page-heading"><h1>{{ t('settings') }}</h1></div>
  <nav v-if="capabilities?.deploymentSettings" :aria-label="t('settings')" class="section-tabs">
    <RouterLink :to="{ name: 'settings' }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="! deployment ? 'page' : undefined" @click="navigate">{{ t('settingsBlog') }}</a>
    </RouterLink>
    <RouterLink :to="{ name: 'settings', query: { view: 'deployment' } }" custom v-slot="{ href, navigate }">
      <a :href="href" class="section-tab" :aria-current="deployment ? 'page' : undefined" @click="navigate">{{ t('settingsDeployment') }}</a>
    </RouterLink>
  </nav>
  <DeploymentSettings v-if="deployment" />
  <BlogSettings v-else />
</template>
