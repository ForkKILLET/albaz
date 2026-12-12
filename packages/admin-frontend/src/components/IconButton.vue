<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue'
import AppIcon from './AppIcon.vue'

defineProps<{ icon: InstanceType<typeof AppIcon>['$props']['name'], label: string }>()
const tipDismissed = ref(false)
const tip = useTemplateRef('tip')
const tipShift = ref(0)

const showTip = async (event: Event) => {
  const button = event.currentTarget as HTMLButtonElement
  tipDismissed.value = false
  tipShift.value = 0
  await nextTick()
  if (! tip.value?.offsetWidth) return
  const { left, right } = button.getBoundingClientRect()
  const center = (left + right) / 2
  const inset = tip.value.offsetWidth / 2 + 8
  const viewport = document.documentElement.clientWidth
  tipShift.value = Math.min(Math.max(center, inset), viewport - inset) - center
}
</script>

<template>
  <button type="button" class="icon-button" :aria-label="label" @pointerenter="showTip"
    @focus="showTip" @keydown.esc="tipDismissed = true">
    <slot><AppIcon :name="icon" /></slot>
    <span v-if="! tipDismissed" ref="tip" class="icon-tip" aria-hidden="true" :style="{ '--tip-shift': tipShift + 'px' }">{{ label }}</span>
  </button>
</template>

<style scoped>
.icon-button { position: relative; display: inline-grid; place-items: center; inline-size: var(--control-height); padding: 0; }
.icon-tip {
  display: none;
  position: absolute;
  z-index: 4;
  --tip-gap: .375rem;
  inset-block-start: calc(100% + var(--tip-gap));
  left: calc(50% + var(--tip-shift));
  transform: translateX(-50%);
  inline-size: max-content;
  max-inline-size: min(18rem, calc(100vw - 1.5rem));
  padding: .25rem .5rem;
  border: 1px solid var(--border);
  border-radius: .3rem;
  background: var(--input);
  color: var(--color-fg);
  font-size: .8rem;
  overflow-wrap: anywhere;
}
.icon-tip::before { content: ''; position: absolute; inset: calc(-1 * var(--tip-gap) - 2px) 0 100%; }
.icon-button:not(:disabled):is(:hover, :focus-visible) > .icon-tip { display: block; }
</style>
