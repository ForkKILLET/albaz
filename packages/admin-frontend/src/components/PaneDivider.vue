<script setup lang="ts">
import { ref } from 'vue'
import { useAdminI18n } from '../i18n'
import { limitPaneSize } from '../pane-size'

const props = defineProps<{ label: string, controls: string, min: number, max: number, unit: 'px' | '%', clickToResize?: boolean }>()
const size = defineModel<number>({ required: true })
const emit = defineEmits<{ settled: [] }>()
const { t, n } = useAdminI18n()
const dragging = ref(false)
let start: { pointer: number, x: number, size: number, scale: number } | undefined
const onDown = (event: PointerEvent) => {
  if (start || event.button !== 0 || ! event.isPrimary) return
  const divider = event.currentTarget as HTMLElement
  const scale = props.unit === '%' ? 100 / (divider.parentElement!.clientWidth - divider.offsetWidth) : 1
  event.preventDefault()
  divider.focus({ preventScroll: true })
  divider.setPointerCapture(event.pointerId)
  start = { pointer: event.pointerId, x: event.clientX, size: size.value, scale }
}
const set = (value: number) => { size.value = limitPaneSize(value, props.min, props.max) }
const coarseStep = () => props.unit === '%' ? 5 : 16
const onMove = (event: PointerEvent) => {
  if (! start || event.pointerId !== start.pointer) return
  const dx = event.clientX - start.x
  if (! dragging.value && Math.abs(dx) < 3) return
  dragging.value = true
  set(start.size + dx * start.scale)
}
const onUp = (event: PointerEvent) => {
  if (! start || event.pointerId !== start.pointer) return
  onMove(event)
  if (! dragging.value && props.clickToResize) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    set(size.value + coarseStep() * (event.clientX < rect.left + rect.width / 2 ? -1 : 1))
  }
  finish(event)
}
const finish = (event: PointerEvent) => {
  if (! start || event.pointerId !== start.pointer) return
  start = undefined
  dragging.value = false
  emit('settled')
}
const onKey = (event: KeyboardEvent) => {
  // One unit is also the smallest change the drag path can store.
  const step = event.shiftKey ? coarseStep() : 1
  switch (event.key) {
    case 'ArrowLeft': set(size.value - step); break
    case 'ArrowRight': set(size.value + step); break
    case 'Home': set(props.min); break
    case 'End': set(props.max); break
    default: return
  }
  event.preventDefault()
  emit('settled')
}
</script>

<template>
  <div class="pane-divider" role="separator" tabindex="0" aria-orientation="vertical" :aria-label="label" :aria-controls="controls"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="size"
    :aria-valuetext="unit === '%' ? n(size / 100, { style: 'percent' }) : t('panePixels', { size: n(size) })"
    :title="t(clickToResize ? 'sidebarResizeHint' : 'paneResizeHint')" :data-dragging="dragging || undefined"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @lostpointercapture="finish" @keydown="onKey" />
</template>

<style scoped>
.pane-divider { display: grid; justify-items: center; cursor: col-resize; touch-action: none; }
.pane-divider::before { content: ''; width: 2px; }
.pane-divider:is(:hover, [data-dragging])::before { background: var(--color-primary); }
.pane-divider:focus-visible { outline-offset: -2px; }
</style>
