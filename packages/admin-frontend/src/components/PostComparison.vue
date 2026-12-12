<script setup lang="ts">
import type { PostVersionComparison } from '@albaz/admin-core/models'
import { useAdminI18n } from '../i18n'
import UnifiedDiff from './UnifiedDiff.vue'

defineProps<{ comparison: PostVersionComparison, remoteLabel: string, revision?: string }>()
const { t } = useAdminI18n()
const labels = {
  title: 'title', summary: 'summary', tags: 'tags', route: 'routePath', createdAt: 'created',
  updatedAt: 'updated', 'content.path': 'contentPath', 'content.mediaType': 'mediaType', 'content.revision': 'content',
} as const
const field = (key: string) => Object.hasOwn(labels, key) ? t(labels[key as keyof typeof labels]) : key
</script>

<template>
  <div class="fields">
    <p v-if="comparison.remoteRevisionMismatch" class="error" role="status">{{ t('remoteRevisionMismatch') }}</p>
    <p v-if="comparison.differences.length" class="muted">{{ comparison.differences.map(field).join(' · ') }}</p>
    <p v-else-if="comparison.local && comparison.remote" class="muted">{{ t('noVersionDifferences') }}</p>
    <p class="actions text-row muted">
      <span>{{ remoteLabel }} <code v-if="revision">{{ revision.slice(0, 8) }}</code></span>
      <span aria-hidden="true">→</span>
      <span>{{ t('latestOnDisk') }}</span>
    </p>
    <p v-if="! comparison.remote || ! comparison.local" class="muted">
      {{ t('diffAbsentVersion', { version: comparison.remote ? t('latestOnDisk') : remoteLabel }) }}
    </p>
    <section class="fields">
      <h3>{{ t('content') }}</h3>
      <UnifiedDiff :label="t('content')" :before="comparison.remote?.content.text" :after="comparison.local?.content.text" />
    </section>
    <details class="metadata-diff">
      <summary>{{ t('metadata') }}</summary>
      <UnifiedDiff :label="t('metadata')" :before="comparison.remote && JSON.stringify(comparison.remote.post, null, 2) + '\n'"
        :after="comparison.local && JSON.stringify(comparison.local.post, null, 2) + '\n'" />
    </details>
  </div>
</template>

<style scoped>
summary { cursor: pointer; }
.metadata-diff[open] summary { margin-block-end: .5rem; }
</style>
