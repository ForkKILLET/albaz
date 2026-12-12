<script setup lang="ts" generic="T extends string">
import { computed, nextTick, ref, useId, watch } from 'vue'

const props = defineProps<{
  label: string
  options: readonly { value: T, label: string, lang?: string }[]
  disabled?: boolean
  hideLabel?: boolean
}>()
const model = defineModel<T>({ required: true })
const id = useId()
const listId = id + '-options'
const optionId = (index: number) => listId + '-' + index
const open = ref(false)
const active = ref(-1)
const selected = computed(() => props.options.findIndex(option => option.value === model.value))
let typed = ''
let lastKeyAt = 0

const activate = (index: number) => {
  active.value = Math.max(0, Math.min(props.options.length - 1, index))
  void nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }))
}

const show = (index = Math.max(selected.value, 0)) => {
  if (props.disabled || ! props.options.length) return
  open.value = true
  typed = ''
  activate(index)
}

const choose = (index: number) => {
  const option = props.options[index]
  if (option) model.value = option.value
  open.value = false
}

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && open.value) {
    open.value = false
  }
  else if (event.key === 'Enter' || event.key === ' ') {
    if (open.value) choose(active.value)
    else show()
  }
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1
    if (open.value) activate(active.value + step)
    else show(selected.value < 0 && step === -1 ? props.options.length - 1 : undefined)
  }
  else if (event.key === 'Home' || event.key === 'End') {
    const index = event.key === 'Home' ? 0 : props.options.length - 1
    if (open.value) activate(index)
    else show(index)
  }
  else if (event.key.length === 1 && ! (event.altKey || event.ctrlKey || event.metaKey || event.isComposing)) {
    if (! open.value) show()
    const now = Date.now()
    if (now - lastKeyAt > 500) typed = ''
    lastKeyAt = now
    typed += event.key.toLocaleLowerCase()
    const prefix = Array.from(typed).every(char => char === typed[0]) ? typed[0] : typed
    const start = prefix.length === 1 ? active.value + 1 : active.value
    for (let offset = 0; offset < props.options.length; offset++) {
      const index = (start + offset) % props.options.length
      if (props.options[index].label.toLocaleLowerCase().startsWith(prefix)) {
        activate(index)
        break
      }
    }
  }
  else return
  event.preventDefault()
}

watch(() => props.disabled, disabled => { if (disabled) open.value = false })
</script>

<template>
  <div class="select-field">
    <span :id="id" :class="{ 'select-label-hidden': hideLabel }">{{ label }}</span>
    <div class="select-control">
      <button
        class="select-trigger" type="button" role="combobox" :disabled="disabled || ! options.length"
        :aria-labelledby="id" :aria-expanded="open" :aria-controls="open ? listId : undefined"
        :aria-activedescendant="open ? optionId(active) : undefined"
        @click="open ? open = false : show()" @blur="open = false" @keydown="onKeydown"
      >
        <span :lang="options[selected]?.lang">{{ options[selected]?.label }}</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" /></svg>
      </button>
      <ul v-if="open" :id="listId" class="select-popup" :aria-labelledby="id" role="listbox">
        <li
          v-for="(option, index) in options" :id="optionId(index)" :key="option.value" role="option"
          :lang="option.lang"
          :aria-selected="index === selected" :class="{ active: index === active }"
          @mouseenter="active = index" @mousedown.prevent @click="choose(index)"
        >{{ option.label }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.select-label-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.select-control { position: relative; min-width: 0; }
.select-trigger { display: flex; justify-content: space-between; align-items: center; gap: .6rem; width: 100%; text-align: left; }
.select-trigger span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
svg { flex: none; color: var(--link); }
.select-popup { position: absolute; z-index: 1; top: calc(100% + .35rem); width: 100%; max-height: 15rem; overflow-y: auto; padding: .25rem; list-style: none; border: 1px solid var(--border); border-radius: .3rem; background: var(--input); box-shadow: 0 .25rem .75rem #0002; }
.select-popup li { cursor: pointer; min-height: var(--control-height); display: flex; align-items: center; padding: .35rem .5rem; border-radius: .2rem; overflow-wrap: anywhere; }
.select-popup li[aria-selected="true"] { color: var(--link); font-weight: 600; }
.select-popup li.active { background: var(--accent-soft); }
</style>
