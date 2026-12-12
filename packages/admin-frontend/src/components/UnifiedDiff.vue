<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { patchDiff, textDiff } from '../diff'
import { useAdminI18n } from '../i18n'

const props = defineProps<{ label: string, before?: string, after?: string, patch?: string }>()
const { t, n } = useAdminI18n()
const sections = computed(() => props.patch === undefined
  ? textDiff(props.before ?? '', props.after ?? '')
  : patchDiff(props.patch))
const expanded = ref(new Set<number>())
const id = useId()
watch(sections, () => expanded.value.clear())

const digits = computed(() => {
  let largest = 0
  for (const { lines } of sections.value ?? []) {
    for (const line of lines) largest = Math.max(largest, line.oldNumber ?? 0, line.newNumber ?? 0)
  }
  return Math.max(3, String(largest).length)
})
</script>

<template>
  <div v-if="sections?.length" class="unified-diff" role="region" :aria-label="label" :style="{ '--diff-digits': digits }">
    <template v-for="(section, index) in sections" :key="index">
      <button v-if="section.folded" type="button" class="diff-fold" :aria-expanded="expanded.has(index)" :aria-controls="`${id}-${index}`"
        @click="expanded.has(index) ? expanded.delete(index) : expanded.add(index)">
        <span class="fold-arrow" aria-hidden="true"></span>
        {{ t(expanded.has(index) ? 'diffHideContext' : 'diffShowContext', { count: n(section.lines.length) }, section.lines.length) }}
      </button>
      <div :id="section.folded ? `${id}-${index}` : undefined" :hidden="section.folded && ! expanded.has(index)">
        <template v-if="! section.folded || expanded.has(index)">
          <div v-for="(line, row) in section.lines" :key="row" class="diff-line" :class="`diff-${line.kind}`">
            <span class="diff-number" aria-hidden="true">{{ line.oldNumber }}</span>
            <span class="diff-number" aria-hidden="true">{{ line.newNumber }}</span>
            <div class="diff-source">
              <span class="diff-marker" aria-hidden="true">{{ line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : '' }}</span>
              <code v-if="line.kind === 'note'">{{ t('diffNoNewline') }}</code>
              <code v-else><span v-if="line.kind !== 'context'" class="diff-sr">{{ t(line.kind === 'added' ? 'diffAddedLine' : 'diffRemovedLine') }}: </span><span>{{ line.text }}</span></code>
            </div>
          </div>
        </template>
      </div>
    </template>
  </div>
  <pre v-else-if="patch" class="unified-diff raw-patch" tabindex="0" :aria-label="label">{{ patch }}</pre>
  <div v-else-if="sections === undefined" class="fields" role="region" :aria-label="label">
    <p class="muted">{{ t('diffTooLarge') }}</p>
    <details v-for="side in ['before', 'after'] as const" :key="side" class="raw-diff">
      <summary>{{ t(side === 'before' ? 'diffBefore' : 'diffAfter') }}</summary>
      <pre class="unified-diff raw-patch">{{ props[side] }}</pre>
    </details>
  </div>
  <p v-else class="muted">{{ t('diffNoChanges') }}</p>
</template>

<style scoped>
.unified-diff { min-width: 0; border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.diff-line {
  display: grid;
  grid-template-columns: repeat(2, calc(var(--diff-digits) * 1ch + .65rem)) minmax(0, 1fr);
  font: .83rem / 1.55 ui-monospace, SFMono-Regular, Consolas, monospace;
  min-height: 1.55em;
}
.diff-number { padding-inline-end: .3rem; text-align: end; color: var(--muted); user-select: none; }
.diff-number + .diff-number { border-inline-end: 1px solid var(--border); }
.diff-source { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr); padding-inline-end: .5rem; }
.diff-source code { white-space: pre-wrap; overflow-wrap: anywhere; }
.diff-marker { text-align: center; font-weight: 700; user-select: none; }
.diff-added { --diff-tone: var(--success); }
.diff-removed { --diff-tone: var(--danger); }
.diff-added, .diff-removed { background: color-mix(in srgb, var(--diff-tone) 14%, var(--input)); }
.diff-marker { color: var(--diff-tone, var(--muted)); }
.diff-note { color: var(--muted); font-style: italic; }
.diff-fold {
  display: flex; align-items: center; gap: .55rem; width: 100%; padding: .4rem .7rem;
  color: var(--link); background: color-mix(in srgb, var(--color-primary) 10%, var(--input));
  border: 0; border-radius: 0; text-align: start; font-size: .85rem;
}
.diff-fold:hover { background: color-mix(in srgb, var(--color-primary) 18%, var(--input)); }
.diff-fold:focus-visible { outline-offset: -2px; }
.fold-arrow { width: .45rem; height: .45rem; flex: none; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.diff-fold[aria-expanded="true"] .fold-arrow { transform: rotate(225deg); }
.raw-patch { padding: .75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.raw-diff summary { cursor: pointer; }
.raw-diff[open] summary { margin-block-end: .5rem; }
.diff-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
