<script setup lang="ts">
import Markdown from '#comp/utils/Markdown.vue'
import type { PostContent } from '#store/blog'
import { computed, ref, useTemplateRef, watch, watchPostEffect } from 'vue'

const props = defineProps<{
  content: PostContent
}>()

const sizeKey = 'albaz:reading-size'
const initialSize = () => {
  try {
    const size = Number(localStorage.getItem(sizeKey))
    if (size >= 30 && size <= 200 && size % 10 === 0) return size
  } catch { /* Storage is optional. */ }
  return 100
}
const size = ref(initialSize())
const fit = ref(false)
const typst = useTemplateRef('typst')
const fitSize = ref<number>()
const current = computed(() => fit.value && fitSize.value ? fitSize.value : size.value)
watch(size, value => {
  try { localStorage.setItem(sizeKey, String(value)) } catch { /* Keep the session preference. */ }
})
watchPostEffect(onCleanup => {
  const svg = props.content.mediaType === 'text/typst' && typst.value?.querySelector<SVGSVGElement>('svg.typst-doc')
  fit.value = false
  fitSize.value = undefined
  if (! svg || ! typst.value) return
  // Typst's default 11pt body should occupy one CSS em, just as in the Admin preview.
  const width = svg.viewBox.baseVal.width / 11
  svg.style.setProperty('--page-width', `${width}em`)
  const observer = new ResizeObserver(([entry]) => {
    const defaultSize = parseFloat(getComputedStyle(document.documentElement).fontSize)
    fitSize.value = Math.round(100 * entry.contentRect.width / (width * defaultSize))
  })
  observer.observe(typst.value)
  onCleanup(() => observer.disconnect())
})
const resize = (value: number) => {
  fit.value = false
  size.value = Math.min(200, Math.max(30, value))
}
</script>

<template>
  <div class="reading-tools" role="group" :aria-label="$t('readingSize')">
    <button v-if="fitSize" type="button" class="field-action" :aria-pressed="fit" @click="fit = ! fit">{{ $t('fitWidth') }}</button>
    <div class="size-controls">
      <button type="button" :aria-label="$t('smaller')" :disabled="current <= 30" @click="resize(Math.ceil(current / 10) * 10 - 10)">A−</button>
      <button type="button" :aria-label="$t('resetSize')" :title="$t('resetSize')" @click="resize(100)">{{ current }}%</button>
      <button type="button" :aria-label="$t('larger')" :disabled="current >= 200" @click="resize(Math.floor(current / 10) * 10 + 10)">A+</button>
    </div>
  </div>
  <div class="post-content" :style="{ fontSize: size + '%' }">
    <template v-if="content.mediaType === 'text/html'">
      <div v-html="content.text" class="html"></div>
    </template>
    <div v-else-if="content.mediaType === 'text/typst'" ref="typst" v-html="content.text" class="typst" :class="{ fit }"></div>
    <template v-else>
      <Markdown :source="content.text" :post="content.post" />
    </template>
  </div>
</template>

<style scoped>
.reading-tools { display: flex; align-items: center; justify-content: flex-end; gap: .5rem; margin-block: -1.5rem 1rem; font-size: .875rem; }
.size-controls { display: inline-flex; border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.size-controls button {
  color: inherit; font: inherit; font-variant-numeric: tabular-nums; background: transparent;
  border: none; padding: .2rem .5rem; min-height: 1.875rem; min-width: 2.25rem; cursor: pointer;
}
.size-controls button + button { border-inline-start: 1px solid var(--border); }
.size-controls button:nth-child(2) { min-width: 4rem; }
.size-controls button:not(:disabled):hover { color: var(--link); background: var(--accent-soft); }
.size-controls button:disabled { opacity: .5; cursor: default; }
@media (pointer: coarse) { .size-controls button { min-height: 2.75rem; min-width: 2.75rem; } }
.post-content { overflow-wrap: anywhere; }
.post-content :deep(pre) { overflow-x: auto; }
.post-content :deep(img) { max-width: 100%; height: auto; }
/* Hide the first heading in the post content since it's shown in the page header */
.post-content:deep(> .html > h1:first-child) {
  display: none;
}
.typst { overflow-x: auto; }
.typst :deep(svg) { max-width: 100%; height: auto; }
.typst :deep(svg.typst-doc) { display: block; margin-inline: auto; max-width: none; width: var(--page-width); }
.typst.fit :deep(svg.typst-doc) { width: 100%; }
.typst :deep(svg.typst-doc .typst-text:is([fill="#000"], [fill="#000000"])) { fill: currentColor; }
.typst :deep(p), .typst :deep(figure), .typst :deep(table) { margin-block: 1rem; }
</style>
