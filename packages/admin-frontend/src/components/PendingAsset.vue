<script setup lang="ts">
import { useAdminI18n } from '../i18n'
import IconButton from './IconButton.vue'
import AppIcon from './AppIcon.vue'

defineProps<{ path: string, compact?: boolean, committing?: boolean }>()
const { t } = useAdminI18n()
</script>

<template>
  <IconButton class="pending-asset" :class="{ compact }" icon="git-commit" :label="t('commitFileHint', { path })">
    <AppIcon name="git-commit" />
    <span v-if="! compact">{{ t(committing ? 'committing' : 'pendingAsset') }}</span>
  </IconButton>
</template>

<style scoped>
.pending-asset.icon-button {
  display: inline-flex; justify-content: center; gap: .35rem; inline-size: auto; min-height: inherit;
  padding: .2rem .5rem; border: 0; background: transparent; color: var(--warning);
}
.pending-asset.compact { flex: none; min-height: 1.5rem; min-width: 1.5rem; padding: .2rem; }
/* Keep the hint inside its row, even at the bottom of the scrollable list. */
.pending-asset.compact :deep(.icon-tip) {
  inset-block-start: 50%; left: auto; right: calc(100% + .35rem); transform: translateY(-50%);
  max-inline-size: min(13rem, calc(100vw - 7rem)); padding: .1rem .4rem; line-height: 1.25;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.pending-asset:hover:not(:disabled) { background: var(--accent-soft); }
</style>
