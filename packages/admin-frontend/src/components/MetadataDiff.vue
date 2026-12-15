<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ContentDependency } from '@albaz/schema'
import type { ContentDependency as Dependency } from '@albaz/schema'
import { useAdminI18n } from '../i18n'
import UnifiedDiff from './UnifiedDiff.vue'

type Metadata = Record<string, unknown>
const props = defineProps<{ before?: Metadata, after?: Metadata, label?: string }>()
const { t, d } = useAdminI18n()
const panelId = useId()
const expanded = ref(true)
const mode = ref<'fields' | 'json'>('fields')
const showHash = ref(false)
const labels = {
  id: 'postId', title: 'title', summary: 'summary', tags: 'tags', 'route.path': 'routePath',
  createdAt: 'created', updatedAt: 'updated', 'content.path': 'contentPath', 'content.mediaType': 'mediaType',
  'content.dependencies': 'contentDependencies',
  'content.revision': 'metadataContentRevision', favicon: 'blogFavicon', 'footer.html': 'footerHtml',
} as const
const fields = (object?: Metadata, prefix = ''): [string, unknown][] => Object.entries(object ?? {}).flatMap(([key, value]) => {
  const path = prefix + key
  if (value && typeof value === 'object' && ! Array.isArray(value) && Object.keys(value).length) return fields(value as Metadata, path + '.')
  return [[path, value]]
})
const tags = (value: unknown) => Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : []
const tagChanges = (value: unknown, other: unknown) => {
  const unchanged = new Set(tags(other))
  return tags(value).map(text => ({ text, changed: ! unchanged.has(text) }))
}
const parseDependencies = (value: unknown): Dependency[] => {
  if (! Array.isArray(value)) return []
  return value.flatMap(item => {
    const parsed = ContentDependency.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}
const dependencyChanges = (value: unknown, other: unknown) => {
  const previous = new Map(parseDependencies(other).map(entry => [entry.path, entry.source]))
  return parseDependencies(value).map(entry => ({ ...entry, changed: previous.get(entry.path) !== entry.source }))
}
const rows = computed(() => {
  const before = new Map(fields(props.before))
  const after = new Map(fields(props.after))
  const keys = new Set([...after.keys(), ...before.keys()])
  if (keys.delete('content.revision')) keys.add('content.revision')
  return [...keys].flatMap(key => {
    const from = before.get(key)
    const to = after.get(key)
    if (JSON.stringify(from) === JSON.stringify(to)) return []
    const tags = key === 'tags' ? { from: tagChanges(from, to), to: tagChanges(to, from) } : undefined
    const dependencies = key === 'content.dependencies' ? { from: dependencyChanges(from, to), to: dependencyChanges(to, from) } : undefined
    if (dependencies && ! [...dependencies.from, ...dependencies.to].some(entry => entry.changed)) return []
    return [{ key, from, to, tags, dependencies }]
  })
})
const text = (key: string, value: unknown) => {
  if (value === undefined || value === '') return '—'
  if (typeof value === 'string') {
    if (key === 'createdAt' || key === 'updatedAt') {
      const date = new Date(value)
      if (! Number.isNaN(date.valueOf())) return d(date, 'datetime')
    }
    return value
  }
  return JSON.stringify(value)
}
const json = (value?: Metadata) => value && JSON.stringify(value, null, 2) + '\n'
</script>

<template>
  <section v-if="rows.length" class="fields metadata-changes" :aria-label="label ?? t('metadataDiff')">
    <div class="actions diff-heading">
      <button type="button" class="disclosure" :aria-expanded="expanded" :aria-controls="panelId" @click="expanded = ! expanded">
        <strong>{{ label ?? t('metadataDiff') }}</strong>
      </button>
      <div v-show="expanded" class="button-group diff-modes" role="group" :aria-label="t('metadataDiffMode')">
        <button type="button" :aria-pressed="mode === 'fields'" @click="mode = 'fields'">{{ t('metadataFieldsMode') }}</button>
        <button type="button" :aria-pressed="mode === 'json'" @click="mode = 'json'">JSON</button>
      </div>
    </div>
    <div v-show="expanded" :id="panelId">
      <table v-if="mode === 'fields'" :aria-label="label ?? t('metadataDiff')">
        <thead><tr><th scope="col">{{ t('metadataField') }}</th><th scope="col">{{ t('diffBefore') }}</th><th scope="col">{{ t('diffAfter') }}</th></tr></thead>
        <tbody><tr v-for="row in rows" :key="row.key">
          <th scope="row">
            <button v-if="row.key === 'content.revision'" type="button" class="hash-toggle" :aria-expanded="showHash" @click="showHash = ! showHash">
              {{ t('metadataContentRevision') }}
            </button>
            <span v-else class="field-name">{{ Object.hasOwn(labels, row.key) ? t(labels[row.key as keyof typeof labels]) : row.key }}</span>
          </th>
          <td v-if="row.key === 'content.revision' && ! showHash" colspan="2" class="muted">SHA-256</td>
          <template v-else>
            <td v-for="side in ['from', 'to'] as const" :key="side" :class="{ [`diff-${side}`]: ! row.tags && ! row.dependencies && row[side] !== undefined }">
              <template v-if="row.tags">
                <div v-if="row.tags[side].length" class="tags">
                  <span v-for="(tag, index) in row.tags[side]" :key="index" class="tag" :class="{ [`tag-${side}`]: tag.changed }">
                    <template v-if="tag.changed">
                      <span aria-hidden="true">{{ side === 'from' ? '−' : '+' }}</span>
                      <span class="sr-only">{{ t(side === 'from' ? 'diffRemovedLine' : 'diffAddedLine') }}: </span>
                    </template>{{ tag.text }}
                  </span>
                </div>
                <span v-else class="muted">—</span>
              </template>
              <template v-else-if="row.dependencies">
                <ul v-if="row.dependencies[side].length" class="dependency-list">
                  <li v-for="entry in row.dependencies[side]" :key="entry.path" class="dependency-row" :class="{ [`tag-${side}`]: entry.changed }">
                    <span v-if="entry.changed"><span aria-hidden="true">{{ side === 'from' ? '−' : '+' }}</span>
                      <span class="sr-only">{{ t(side === 'from' ? 'diffRemovedLine' : 'diffAddedLine') }}</span>
                    </span>
                    <code>{{ entry.path }}</code>
                    <span class="muted dependency-source">{{ t(entry.source === 'auto' ? 'autoDependency' : 'manualDependency') }}</span>
                  </li>
                </ul>
                <span v-else class="muted">—</span>
              </template>
              <code v-else-if="['route.path', 'content.path', 'content.revision', 'footer.html'].includes(row.key)">{{ text(row.key, row[side]) }}</code>
              <span v-else>{{ text(row.key, row[side]) }}</span>
            </td>
          </template>
        </tr></tbody>
      </table>
      <UnifiedDiff v-else :label="t('metadataJsonDiff')" :before="json(before)" :after="json(after)" />
    </div>
  </section>
</template>

<style scoped>
.metadata-changes { gap: .45rem; margin-block: .25rem; }
table { width: 100%; border-collapse: collapse; text-align: start; font-size: .875rem; }
.diff-heading { justify-content: space-between; }
.disclosure { min-height: 1.75rem; border: 0; padding: 0; background: transparent; text-align: start; overflow-wrap: anywhere; }
.diff-modes { --group-control-height: 1.75rem; }
.diff-modes button { padding: .2rem .55rem; font-size: .8rem; }
th, td { vertical-align: top; border-block-end: 1px solid var(--border); padding: .35rem .5rem; overflow-wrap: anywhere; white-space: pre-wrap; }
th:first-child { width: 1%; }
thead th:not(:first-child) { width: 50%; }
.field-name, .hash-toggle { display: inline-block; inline-size: max-content; max-inline-size: clamp(4rem, 18vw, 10rem); overflow-wrap: anywhere; }
.hash-toggle { border: 0; background: transparent; color: var(--link); min-height: 0; padding: 0; font-weight: inherit; text-align: start; }
.hash-toggle::after { content: ''; display: inline-block; inline-size: .4em; block-size: .4em; margin-inline-start: .45em; border: solid currentColor; border-width: 0 1.5px 1.5px 0; vertical-align: .15em; transform: rotate(-45deg); }
.hash-toggle[aria-expanded="true"]::after { transform: translateY(-.1em) rotate(45deg); }
thead { color: var(--muted); }
.diff-from { background: color-mix(in srgb, var(--danger) 13%, transparent); }
.diff-to { background: color-mix(in srgb, var(--success) 13%, transparent); }
.tag-from { background: color-mix(in srgb, var(--danger) 15%, transparent); color: var(--danger); }
.tag-to { background: color-mix(in srgb, var(--success) 15%, transparent); color: var(--success); }
.sr-only { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
