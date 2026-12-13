<script setup lang="ts">
import Markdown from '#comp/utils/Markdown.vue'
import type { PostContent } from '#store/blog'

defineProps<{
  content: PostContent
}>()
</script>

<template>
  <div class="post-content">
    <template v-if="content.mediaType === 'text/html'">
      <div v-html="content.text" class="html"></div>
    </template>
    <div v-else-if="content.mediaType === 'text/typst'" v-html="content.text" class="typst"></div>
    <template v-else>
      <Markdown :source="content.text" :post="content.post" />
    </template>
  </div>
</template>

<style scoped>
/* Hide the first heading in the post content since it's shown in the page header */
.post-content:deep(> .html > h1:first-child) {
  display: none;
}
.typst { overflow-wrap: anywhere; }
.typst :deep(svg), .typst :deep(img) { max-width: 100%; height: auto; }
.typst :deep(svg.typst-doc .typst-text:is([fill="#000"], [fill="#000000"])) { fill: currentColor; }
.typst :deep(p), .typst :deep(figure), .typst :deep(table) { margin-block: 1rem; }
</style>
