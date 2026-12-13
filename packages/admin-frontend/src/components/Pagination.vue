<script setup lang="ts">
import { useAdminI18n } from '../i18n'

defineProps<{ page: number, total?: number, hasNext: boolean, busy?: boolean }>()
defineEmits<{ change: [page: number] }>()
const { t, n } = useAdminI18n()
</script>

<template>
  <nav v-if="page > 1 || hasNext" class="actions pagination" :aria-label="t('pagination')" :aria-busy="busy || undefined">
    <button type="button" :disabled="busy || page === 1" @click="$emit('change', page - 1)">{{ t('previousPage') }}</button>
    <span class="muted" role="status">{{ total === undefined ? t('currentPage', { page: n(page) }) : t('pageOf', { page: n(page), total: n(total) }) }}</span>
    <button type="button" :disabled="busy || ! hasNext" @click="$emit('change', page + 1)">{{ t('nextPage') }}</button>
  </nav>
</template>

<style scoped>
.pagination { justify-content: end; margin-block: .75rem; }
</style>
