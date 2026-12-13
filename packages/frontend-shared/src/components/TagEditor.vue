<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import IconButton from './IconButton.vue'

const props = defineProps<{
  tags: readonly string[], choices: readonly string[], allowNew?: boolean, locale?: string,
  labels: { tags: string, placeholder: string, remove: (tag: string) => string, create?: (tag: string) => string, clear?: string, suggestions: string, noMatches?: string },
}>()
const query = defineModel<string>('query', { required: true })
const emit = defineEmits<{ add: [tag: string], remove: [index: number], clear: [] }>()
const inputId = useId()
const listId = `${inputId}-suggestions`
const optionId = (index: number) => `${listId}-${index}`
const input = useTemplateRef('input')
const scrollport = useTemplateRef('scrollport')
const chips = useTemplateRef('chips')
const open = ref(false)
const active = ref(-1)
const filter = computed(() => ! props.allowNew)
const clippedStart = ref(false)
const clippedEnd = ref(false)

const updateOverflow = () => {
  const row = scrollport.value
  if (! row) return
  clippedStart.value = row.scrollLeft > 1
  clippedEnd.value = row.scrollWidth - row.clientWidth - row.scrollLeft > 1
}
watch([scrollport, chips], ([row, content], _, onCleanup) => {
  if (! filter.value || ! row || ! content) return
  const observer = new ResizeObserver(updateOverflow)
  observer.observe(row)
  observer.observe(content)
  onCleanup(() => observer.disconnect())
})
const revealChip = (event: FocusEvent) => {
  if (filter.value && event.target instanceof HTMLElement) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

const trimmedQuery = computed(() => query.value.trim())
const term = computed(() => trimmedQuery.value.toLocaleLowerCase(props.locale))
const exactMatch = computed(() => props.choices.find(tag => tag === trimmedQuery.value)
  ?? props.choices.find(tag => tag.toLocaleLowerCase(props.locale) === term.value))
const newTag = computed(() => ! filter.value && trimmedQuery.value && ! exactMatch.value
  && ! props.tags.some(tag => tag.toLocaleLowerCase(props.locale) === term.value) ? trimmedQuery.value : undefined)
const suggestions = computed(() => {
  const selected = new Set(props.tags)
  const prefix: string[] = []
  const other: string[] = []
  for (const tag of props.choices) {
    if (selected.has(tag)) continue
    const name = tag.toLocaleLowerCase(props.locale)
    if (! filter.value && tag === exactMatch.value) prefix.unshift(tag)
    else if (name.startsWith(term.value)) prefix.push(tag)
    else if (name.includes(term.value)) other.push(tag)
  }
  const matches = [...prefix, ...other]
  if (filter.value) return matches
  const limited = matches.slice(0, 8)
  if (newTag.value) limited.push(newTag.value)
  return limited
})
const expanded = computed(() => open.value && suggestions.value.length > 0)
const noMatches = computed(() => filter.value && open.value && ! suggestions.value.length && !! query.value.trim())
watch(suggestions, () => { active.value = -1 })

const close = () => {
  open.value = false
  active.value = -1
}
const choose = (tag: string) => {
  emit('add', tag)
  input.value?.focus()
  if (filter.value) open.value = true
  else close()
}
const remove = (index: number) => {
  emit('remove', index)
  input.value?.focus()
}
const clear = () => {
  query.value = ''
  emit('clear')
  input.value?.focus()
}
const onKeydown = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape' && (expanded.value || noMatches.value)) {
    close()
    event.preventDefault()
    event.stopPropagation()
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    if (! expanded.value) return
    const tag = suggestions.value[active.value]
    if (tag) choose(tag)
    else if (! filter.value) {
      const candidate = newTag.value ?? exactMatch.value
      if (candidate && ! props.tags.includes(candidate)) choose(candidate)
    }
    else if (suggestions.value.length === 1) choose(suggestions.value[0]!)
  }
  else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.value.length) {
    event.preventDefault()
    const last = suggestions.value.length - 1
    const step = event.key === 'ArrowDown' ? 1 : -1
    active.value = open.value && active.value >= 0 ? Math.max(0, Math.min(last, active.value + step)) : step > 0 ? 0 : last
    open.value = true
    void nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }))
  }
}
</script>

<template>
  <div class="tag-editor" :class="{ 'tag-filter': filter }">
    <label :for="inputId">{{ labels.tags }}</label>
    <div class="tag-control">
      <div class="tag-field">
        <div v-if="tags.length" class="tag-chips" :class="{ 'clipped-start': clippedStart, 'clipped-end': clippedEnd }">
          <div ref="scrollport" class="tag-scroll" @focusin="revealChip" @scroll.passive="updateOverflow">
            <div ref="chips" class="tags">
              <span v-for="(tag, index) in tags" :key="index" class="tag editable-tag">
                <span class="tag-label">{{ tag }}</span>
                <IconButton class="filter-button tag-remove" :label="labels.remove(tag)" @click="remove(index)">
                  <span class="tag-remove-circle"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg></span>
                </IconButton>
              </span>
            </div>
          </div>
        </div>
        <div class="tag-input">
          <input :id="inputId" ref="input" v-model="query" class="filter-input" role="combobox" autocomplete="off" aria-autocomplete="list"
            :aria-expanded="expanded" :aria-controls="expanded ? listId : undefined"
            :aria-activedescendant="expanded && active >= 0 ? optionId(active) : undefined"
            :placeholder="labels.placeholder" @focus="open = true" @click="open = true" @input="open = true" @blur="close" @keydown="onKeydown" />
        </div>
        <IconButton v-if="filter && labels.clear && tags.length > 1" class="filter-button clear-tags" :label="labels.clear" @click="clear">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
        </IconButton>
      </div>
      <ul v-if="expanded" :id="listId" class="select-popup tag-suggestions" role="listbox" :aria-label="labels.suggestions">
        <li v-for="(tag, index) in suggestions" :id="optionId(index)" :key="tag" role="option" :aria-selected="active === index"
          :class="{ 'new-tag-option': tag === newTag }" :aria-label="tag === newTag ? labels.create?.(tag) : undefined"
          @mousedown.prevent @click="choose(tag)">
          <span>{{ tag }}</span>
          <svg v-if="tag === newTag" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
            <path d="M3 8h10M8 3v10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </li>
      </ul>
      <p v-else-if="noMatches" class="select-popup no-tag-matches" role="status">{{ labels.noMatches }}</p>
    </div>
  </div>
</template>

<style scoped>
.tag-editor, .tag-field { display: grid; gap: .5rem; min-width: 0; }
.tag-editor { gap: .3rem; }
.editable-tag { --remove-target: max(24px, 1.5rem); position: relative; padding-inline-end: calc(var(--remove-target) + .15rem); }
.tag-label { min-width: 0; }
.icon-button.tag-remove {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 0;
  display: flex;
  justify-content: end;
  inline-size: var(--remove-target);
  min-height: 0;
  border: 0;
  padding: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
}
.tag-remove::before {
  /* Keep a 24px hit area without painting outside the chip. */
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 50%;
  height: max(24px, 100%);
  transform: translateY(-50%);
}
.tag-remove-circle {
  display: grid;
  place-items: center;
  block-size: 100%;
  aspect-ratio: 1;
  max-inline-size: 100%;
  border-radius: inherit;
}
.tag-remove:hover:not(:disabled) .tag-remove-circle { background: var(--accent-soft); }
.tag-remove:focus-visible { outline: none; }
.tag-remove:focus-visible .tag-remove-circle { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tag-control { position: relative; max-width: 25rem; }
.tag-suggestions li { cursor: pointer; min-height: var(--control-height); display: flex; align-items: center; padding: .35rem .5rem; border-radius: .2rem; overflow-wrap: anywhere; }
.tag-suggestions li:is(:hover, [aria-selected="true"]) { background: var(--accent-soft); color: var(--link); }
.tag-suggestions .new-tag-option { justify-content: space-between; gap: .5rem; color: var(--success); }
.tag-suggestions .new-tag-option:is(:hover, [aria-selected="true"]) { background: color-mix(in srgb, var(--success) 13%, var(--input)); }
.new-tag-option svg { flex: none; }
.no-tag-matches { padding: .45rem .75rem; color: var(--muted); }
.tag-filter { font-size: .875rem; }
.tag-filter .tag-control, .tag-filter .tag-input { min-width: 0; max-width: none; }
.tag-filter .tag-field {
  display: flex; align-items: center; gap: .3rem; min-height: var(--control-height);
  border: 1px solid var(--border); border-radius: .3rem; padding: .15rem .4rem; background: var(--input);
}
.tag-filter .tag-field:has(input:focus) { border-color: var(--color-primary); outline: 2px solid var(--color-primary); outline-offset: 1px; }
.tag-filter .tag-input { flex: 1 0 6.5rem; min-width: 0; }
.tag-filter .tag-input input { border: 0; background: none; padding: .2rem; min-height: 1.8rem; outline: none; }
.tag-filter .clear-tags { flex: none; inline-size: 1.8rem; min-height: 1.8rem; }
@media (width > 38rem) {
  .tag-filter .tag-chips { position: relative; flex: 0 1 auto; min-width: 0; }
  .tag-filter .tag-scroll { overflow-x: auto; }
  .tag-filter .tag-scroll::-webkit-scrollbar { height: .2rem; }
  .tag-filter .tag-scroll::-webkit-scrollbar-thumb { background: var(--muted); border-radius: 999px; }
  .tag-filter .tags { width: max-content; flex-wrap: nowrap; padding-block: 1px; }
  .tag-filter .tag-label { white-space: nowrap; }
  .tag-filter .tag-remove :deep(.icon-tip) { display: none; }
  .tag-chips.clipped-start::before, .tag-chips.clipped-end::after {
    content: ''; position: absolute; z-index: 1; pointer-events: none; inset-block: 0; width: .8rem;
  }
  .tag-chips.clipped-start::before { left: 0; background: linear-gradient(to right, var(--input), transparent); }
  .tag-chips.clipped-end::after { right: 0; background: linear-gradient(to left, var(--input), transparent); }
}
@media (max-width: 38rem) {
  .tag-filter .tag-field { flex-wrap: wrap; }
  .tag-filter .tag-chips, .tag-filter .tag-scroll, .tag-filter .tags { display: contents; }
  .tag-filter .tag-input { flex-basis: min(6.5rem, 100%); }
}
</style>
