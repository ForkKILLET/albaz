<script setup lang="ts">
import { computed } from 'vue'
import type { PostProgress } from '#store/blog'

interface Row {
  name: string
  ready: boolean
  detail: string
  percent?: number
  failed?: boolean
}

const props = defineProps<{ progress?: PostProgress }>()
const stage = computed(() => props.progress?.stage ?? 'index')
const rows = computed<Row[]>(() => {
  if (props.progress?.stage !== 'prepare') return []
  const { resources } = props.progress
  const { content } = resources
  const downloads = (['engine', 'fonts', 'renderer'] as const).map(name => {
    const { ready, bytes, total } = resources[name]
    const percent = bytes && total && bytes <= total ? Math.floor(bytes / total * 100) : undefined
    const size = bytes ? (bytes / 1048576).toFixed(1) + ' MiB' : ''
    return { name, ready, percent, detail: percent === undefined ? size : percent + '% · ' + size }
  })
  const items: Row[] = [
    { name: 'source', ...content, detail: content.path },
    ...downloads,
  ]
  for (const name of ['dependencies', 'packages'] as const) {
    const { loaded, total, failed } = resources[name]
    if (total) items.push({
      name, ready: loaded === total, failed: failed > 0 && loaded + failed === total,
      detail: loaded + ' / ' + total, percent: Math.floor(loaded / total * 100),
    })
  }
  return items
})
</script>

<template>
  <div class="loading">
    <span role="status">{{ $t('loading.' + stage) }}</span>
    <div v-if="rows.length" class="resources">
      <div v-for="row in rows" :key="row.name" class="row">
        <span>{{ $t('loading.' + row.name) }}</span>
        <div class="track" role="progressbar" :aria-label="$t('loading.' + row.name)"
          :aria-valuenow="row.ready ? 100 : row.percent">
          <div :class="{ unknown: ! row.ready && ! row.failed && row.percent === undefined }"
            :style="{ width: (row.ready ? 100 : row.percent ?? (row.failed ? 0 : 30)) + '%' }"></div>
        </div>
        <span class="detail" :title="row.detail">{{ row.detail }}</span>
        <span v-if="row.ready" class="ready">✓</span>
        <span v-else-if="row.failed" class="detail">{{ $t('loading.fallback') }}</span>
      </div>
    </div>
    <template v-else>
      <div class="track" role="progressbar" :aria-label="$t('loading.' + stage)">
        <div class="unknown"></div>
      </div>
      <code v-if="progress && 'path' in progress">{{ progress.path }}</code>
    </template>
  </div>
</template>

<style scoped>
.loading { display: grid; gap: .6rem; font-size: .9rem; padding-block: .5rem; }
.resources { display: grid; grid-template-columns: auto minmax(3rem, 1fr) minmax(0, min(40%, 10rem)) minmax(1em, auto); gap: .35rem .6rem; }
.row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; }
.detail, code { font-size: .825rem; color: var(--muted); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.detail { text-align: right; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ready { color: var(--link); }
.track { height: .25rem; background: var(--accent-soft); border-radius: 1rem; overflow: hidden; }
.track > div { height: 100%; background: var(--link); border-radius: inherit; }
.unknown { width: 30%; animation: loading 1.4s ease-in-out infinite alternate; }
@keyframes loading { to { transform: translateX(233.33%); } }
@media (prefers-reduced-motion: reduce) { .unknown { animation: none; margin: auto; } }
</style>
