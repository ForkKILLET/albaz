<script setup lang="ts">
import defaultIcon from '../albaz.svg'

defineProps<{ href?: string }>()
</script>

<template>
  <Teleport to="head">
    <link rel="icon" :href="href || defaultIcon" />
  </Teleport>
</template>
