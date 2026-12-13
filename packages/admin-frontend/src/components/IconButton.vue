<script setup lang="ts">
import IconButton from '@albaz/frontend-shared/IconButton.vue'
import AppIcon from './AppIcon.vue'

defineProps<{ icon: InstanceType<typeof AppIcon>['$props']['name'], label: string }>()
</script>

<template>
  <IconButton :label="label"><slot><AppIcon :name="icon" /></slot></IconButton>
</template>
