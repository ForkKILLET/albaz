<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from './IconButton.vue'

defineProps<{ aboveBackToTop: boolean }>()
const message = defineModel<UiMessage>()
const { t } = useAdminI18n()
const hovered = ref(false)
const focused = ref(false)
const dismiss = () => {
  message.value = undefined
  hovered.value = focused.value = false
}
watch([message, hovered, focused], ([current, mouse, focus], _, onCleanup) => {
  if (! current || mouse || focus) return
  const timer = setTimeout(dismiss, 5000)
  onCleanup(() => clearTimeout(timer))
})
</script>

<template>
  <div class="save-toast" :class="{ 'is-visible': message, 'above-back-to-top': aboveBackToTop }"
    @mouseenter="hovered = true" @mouseleave="hovered = false" @focusin="focused = true" @focusout="focused = false">
    <span role="status" aria-atomic="true">{{ message?.() }}</span>
    <IconButton v-if="message" icon="x" :label="t('dismiss')" @click="dismiss" />
  </div>
</template>

<style scoped>
.save-toast { position: fixed; z-index: 10; inset-inline-end: 1rem; inset-block-end: max(1rem, env(safe-area-inset-bottom)); }
.save-toast.is-visible {
  display: flex; align-items: center; gap: .5rem; max-inline-size: min(26rem, calc(100% - 2rem));
  padding: .35rem .5rem .35rem .85rem; overflow-wrap: anywhere;
  background: var(--surface); border: 1px solid var(--border); border-inline-start: 3px solid var(--success);
  border-radius: .4rem; box-shadow: 0 .25rem 1rem #0003;
}
.save-toast > button { flex: none; background: transparent; border: 0; border-radius: 50%; }
.save-toast > button:is(:hover, :focus-visible) { background: var(--accent-soft); }
.save-toast :deep(.icon-tip) { inset-block-start: auto; inset-block-end: calc(100% + var(--tip-gap)); }
.save-toast :deep(.icon-tip)::before { inset: 100% 0 calc(-1 * var(--tip-gap) - 2px); }
@media (max-width: 750px) {
  .save-toast.above-back-to-top { inset-block-end: calc(max(1rem, env(safe-area-inset-bottom)) + 3.25rem); }
}
</style>
