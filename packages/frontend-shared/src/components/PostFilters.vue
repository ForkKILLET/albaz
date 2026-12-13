<script setup lang="ts">
import { ref } from 'vue'
import TagEditor from './TagEditor.vue'

defineProps<{
  choices: readonly string[], locale?: string,
  labels: InstanceType<typeof TagEditor>['$props']['labels'] & { search: string, searchPlaceholder: string },
}>()
const search = defineModel<string>('search', { required: true })
const tags = defineModel<string[]>('tags', { required: true })
const tagQuery = ref('')
</script>

<template>
  <label class="search-field">{{ labels.search }} <input v-model="search" class="filter-input" type="search" :placeholder="labels.searchPlaceholder" /></label>
  <TagEditor v-model:query="tagQuery" :tags="tags" :choices="choices" :locale="locale" :labels="labels"
    @add="tags = [...tags, $event]; tagQuery = ''"
    @remove="tags = tags.filter((_, index) => index !== $event)" @clear="tags = []" />
</template>
