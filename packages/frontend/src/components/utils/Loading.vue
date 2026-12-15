<script setup lang="ts">
import { computed } from 'vue'
import type { PostProgress } from '#store/blog'

const props = defineProps<{ progress?: PostProgress }>()
const stage = computed(() => props.progress?.stage ?? 'index')
const download = computed(() => props.progress && 'bytes' in props.progress ? props.progress : undefined)
const part = computed(() => {
  const { bytes, total } = download.value ?? {}
  return bytes && total && bytes <= total ? bytes / total : undefined
})
</script>

<template>
  <div class="loading">
    <div class="status">
      <span role="status">{{ $t('loading.' + stage) }}</span>
      <span v-if="download?.bytes" class="amount">
        <template v-if="part !== undefined">{{ Math.floor(part * 100) }}% · </template>
        {{ (download.bytes / 1048576).toFixed(1) }} MiB
      </span>
    </div>
    <div class="track" role="progressbar" :aria-label="$t('loading.' + stage)"
      :aria-valuenow="part === undefined ? undefined : Math.floor(part * 100)">
      <div :class="{ unknown: part === undefined }" :style="{ width: (part ?? .3) * 100 + '%' }"></div>
    </div>
    <code v-if="progress && 'path' in progress">{{ progress.path }}</code>
  </div>
</template>

<style scoped>
.loading { display: grid; gap: .6rem; font-size: .9rem; padding-block: .5rem; }
.status { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; flex-wrap: wrap; }
.amount, code { font-size: .825rem; color: var(--muted); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.track { height: .25rem; background: var(--accent-soft); border-radius: 1rem; overflow: hidden; }
.track > div { height: 100%; background: var(--link); border-radius: inherit; }
.unknown { animation: loading 1.4s ease-in-out infinite alternate; }
@keyframes loading { to { transform: translateX(233.33%); } }
@media (prefers-reduced-motion: reduce) { .unknown { animation: none; margin: auto; } }
</style>
