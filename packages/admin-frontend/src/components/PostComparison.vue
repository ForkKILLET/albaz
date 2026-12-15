<script setup lang="ts">
import type { PostVersionComparison } from '@albaz/admin-core/models'
import { useAdminI18n } from '../i18n'
import UnifiedDiff from './UnifiedDiff.vue'
import MetadataDiff from './MetadataDiff.vue'

defineProps<{ comparison: PostVersionComparison, remoteLabel: string, revision?: string }>()
const { t } = useAdminI18n()
</script>

<template>
  <div class="fields">
    <p v-if="comparison.remoteRevisionMismatch" class="error" role="status">{{ t('remoteRevisionMismatch') }}</p>
    <p v-if="! comparison.differences.length && comparison.local && comparison.remote" class="muted">{{ t('noVersionDifferences') }}</p>
    <p class="actions text-row muted">
      <span>{{ remoteLabel }} <code v-if="revision">{{ revision.slice(0, 8) }}</code></span>
      <span aria-hidden="true">→</span>
      <span>{{ t('latestOnDisk') }}</span>
    </p>
    <p v-if="! comparison.remote || ! comparison.local" class="muted">
      {{ t('diffAbsentVersion', { version: comparison.remote ? t('latestOnDisk') : remoteLabel }) }}
    </p>
    <section class="diff-stack">
      <h3>{{ t('content') }}</h3>
      <UnifiedDiff :label="t('content')" :before="comparison.remote?.content.text" :after="comparison.local?.content.text" />
    </section>
    <MetadataDiff :before="comparison.remote?.post" :after="comparison.local?.post" />
  </div>
</template>

<style scoped>
h3 { font: inherit; }
</style>
