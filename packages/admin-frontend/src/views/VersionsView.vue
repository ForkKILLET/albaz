<script setup lang="ts">
import CommitHistory from '../components/CommitHistory.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'

const { capabilities } = useAdmin()
const { t } = useAdminI18n()
</script>

<template>
  <div class="page-heading"><h1>{{ t('versions') }}</h1></div>
  <CommitHistory v-if="capabilities?.git" />
  <p v-else class="muted">{{ t('gitUnavailable') }}</p>
</template>
