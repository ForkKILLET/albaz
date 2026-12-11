<script setup lang="ts">
import PostTagV from './PostTagV.vue'

defineProps<{
  tags: string[]
}>()
</script>

<template>
  <span class="tags">
    <PostTagV v-for="(tag, index) in tags" :key="index" :tag="tag" />
  </span>
</template>
