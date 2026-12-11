<script setup lang="ts">
defineProps<{
  date: Date
}>()
</script>

<template>
  <time :datetime="date.toISOString()">{{ date.toLocaleDateString() }}</time>
</template>

<style scoped>
time {
  color: var(--muted);
}
</style>
