<script setup lang="ts">
import type { PostVersionComparison } from '@albaz/admin-core/models'
import { useAdminI18n } from '../i18n'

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
    <div class="comparison">
      <div v-for="(entry, side) in { remote: comparison.remote, local: comparison.local }" :key="side" class="fields">
        <h3>{{ side === 'remote' ? remoteLabel : t('latestOnDisk') }} <code v-if="side === 'remote' && revision">{{ revision.slice(0, 8) }}</code></h3>
        <template v-if="entry">
          <details>
            <summary>{{ t('metadata') }}</summary>
            <pre tabindex="0">{{ JSON.stringify(entry.post, null, 2) }}</pre>
          </details>
          <pre tabindex="0">{{ entry.content.text }}</pre>
        </template>
        <p v-else class="muted">{{ t('postAbsentInVersion') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.comparison > div { border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; }
summary { cursor: pointer; }
pre { background: var(--input); border-radius: .3rem; padding: .75rem; max-height: 26rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 650px) { .comparison { grid-template-columns: minmax(0, 1fr); } }
</style>
