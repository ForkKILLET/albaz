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
</style>
