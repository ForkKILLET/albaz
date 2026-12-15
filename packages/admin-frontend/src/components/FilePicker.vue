<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { buildFileTree, searchFileTree, type FileNode } from '../file-tree'
import FileTreeNode from './FileTreeNode.vue'

const props = defineProps<{
  paths: readonly string[]
  locale: string
  label: string
  searchLabel: string
  searchScopeLabel: string
  locationLabel: string
  rootLabel: string
  expandLabel: (name: string) => string
  collapseLabel: (name: string) => string
}>()
const emit = defineEmits<{ select: [path: string] }>()
defineSlots<{
  options?(): unknown
  'file-suffix'?(props: { path: string }): unknown
  empty(props: { searching: boolean }): unknown
  actions?(props: { selection?: 'directory' | 'file', confirm: () => void }): unknown
}>()
const query = ref('')
const browsePath = ref('')
const browseOpen = ref(new Set<string>())
const searchOverrides = ref(new Map<string, boolean>())
const activePath = ref<string>()
const searchInput = useTemplateRef('searchInput')
const viewport = useTemplateRef('viewport')
const term = computed(() => query.value.trim().replace(/^\/+|\/+$/g, '').toLocaleLowerCase(props.locale))
const roots = computed(() => buildFileTree(props.paths, props.locale))
const breadcrumbs = computed(() => {
  const trail = [{ path: '', name: props.rootLabel, children: roots.value }]
  for (const name of browsePath.value.split('/')) {
    const node = trail.at(-1)!.children.find(entry => entry.name === name && entry.children)
    if (! node?.children) break
    trail.push({ path: node.path, name: node.name, children: node.children })
  }
  return trail
})
const current = computed(() => breadcrumbs.value.at(-1)!)
const visibleRoots = computed(() => term.value
  ? searchFileTree(roots.value, term.value, props.locale)
  : current.value.children)
const expanded = (node: FileNode) => term.value
  ? searchOverrides.value.get(node.path) ?? !! node.matchBelow
  : browseOpen.value.has(node.path)
const disclosureLabel = (node: FileNode) => (expanded(node) ? props.collapseLabel : props.expandLabel)(node.name)
const rows = computed(() => {
  const result: FileNode[] = []
  const visit = (nodes: FileNode[]) => {
    for (const node of nodes) {
      result.push(node)
      if (node.children && expanded(node)) visit(node.children)
    }
  }
  visit(visibleRoots.value)
  return result
})
const selected = computed(() => rows.value.find(row => row.path === activePath.value))
const tabPath = computed(() => selected.value?.path ?? rows.value[0]?.path)
watch(rows, () => {
  if (! selected.value) activePath.value = undefined
})
watch(term, () => {
  activePath.value = undefined
  searchOverrides.value.clear()
  if (viewport.value) viewport.value.scrollTop = 0
})

const focus = async (path?: string) => {
  if (! path) return
  await nextTick()
  viewport.value?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus()
}
const navigate = (path: string, returnFocus?: string) => {
  activePath.value = undefined
  browsePath.value = path
  query.value = ''
  if (viewport.value) viewport.value.scrollTop = 0
  const target = returnFocus ?? current.value.children[0]?.path
  if (target) void focus(target)
  else searchInput.value?.focus()
}
const goUpTo = (path: string) => {
  const exited = breadcrumbs.value.find((_, index, trail) => trail[index - 1]?.path === path)
  if (exited) navigate(path, exited.path)
}
const toggle = (node: FileNode) => {
  if (term.value) searchOverrides.value.set(node.path, ! expanded(node))
  else if (! browseOpen.value.delete(node.path)) browseOpen.value.add(node.path)
}
const activate = (node: FileNode) => {
  if (node.children) navigate(node.path)
  else emit('select', node.path)
}
const confirm = () => {
  if (selected.value) activate(selected.value)
}
const eventRow = (event: Event) => event.target instanceof Element
  ? event.target.closest<HTMLElement>('[data-path]')?.dataset.path : undefined
const click = (event: MouseEvent) => {
  if (! (event.target instanceof Element) || ! event.target.closest('[data-tree-row]')) return
  const node = rows.value.find(row => row.path === eventRow(event))
  if (! node) return
  if (node.children && event.target.closest('[data-disclosure]')) {
    const hidesSelection = expanded(node) && selected.value?.path.startsWith(node.path + '/')
    toggle(node)
    if (hidesSelection) void focus(node.path)
  }
  else if (selected.value?.path === node.path) activate(node)
  else void focus(node.path)
}
const keydown = (event: KeyboardEvent) => {
  if (event.target instanceof Element && event.target.closest('[data-disclosure]')) return
  const index = rows.value.findIndex(row => row.path === eventRow(event))
  const node = rows.value[index]
  if (! node || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  let target: string | undefined
  switch (event.key) {
    case 'ArrowDown': target = rows.value[index + 1]?.path; break
    case 'ArrowUp': target = rows.value[index - 1]?.path; break
    case 'Home': target = rows.value[0]?.path; break
    case 'End': target = rows.value.at(-1)?.path; break
    case 'ArrowRight':
      if (node.children) {
        if (expanded(node)) target = node.children[0]?.path
        else toggle(node)
      }
      break
    case 'ArrowLeft':
      if (node.children && expanded(node)) toggle(node)
      else if (node.path.includes('/')) {
        const parent = node.path.slice(0, node.path.lastIndexOf('/'))
        if (rows.value.some(row => row.path === parent)) target = parent
      }
      break
    case 'Enter': activate(node); break
    case ' ': break
    default: return
  }
  event.preventDefault()
  void focus(target)
}
</script>

<template>
  <input ref="searchInput" v-model="query" type="search" autofocus :aria-label="searchLabel"
    :placeholder="searchScopeLabel" @keydown.down.prevent="focus(tabPath)" />
  <slot name="options" />
  <p v-if="term" class="muted tree-scope">{{ searchScopeLabel }}</p>
  <nav v-else class="tree-location" :aria-label="locationLabel">
    <ol class="tree-crumbs">
      <li v-for="crumb in breadcrumbs" :key="crumb.path">
        <span v-if="crumb.path" class="muted" aria-hidden="true">/</span>
        <span v-if="crumb === current" aria-current="location">{{ crumb.name }}</span>
        <button v-else type="button" class="tree-crumb" @click="goUpTo(crumb.path)">{{ crumb.name }}</button>
      </li>
    </ol>
  </nav>
  <div ref="viewport" class="file-tree-viewport">
    <ul v-if="rows.length" class="file-tree" role="tree" :aria-label="label"
      @click="click" @keydown="keydown" @focusin="activePath = eventRow($event)">
      <FileTreeNode v-for="node in visibleRoots" :key="node.path" :node="node" :active-path="tabPath"
        :selected-path="selected?.path" :expanded="expanded" :disclosure-label="disclosureLabel">
        <template #default="entry"><slot name="file-suffix" v-bind="entry" /></template>
      </FileTreeNode>
    </ul>
    <slot v-else name="empty" :searching="!! term" />
  </div>
  <slot name="actions" :selection="selected && (selected.children ? 'directory' : 'file')" :confirm="confirm" />
</template>

<style scoped>
.file-tree-viewport {
  block-size: min(40dvh, 17rem);
  overflow: auto;
  scrollbar-gutter: stable;
  background: var(--input);
  border-radius: .3rem;
}
.file-tree-viewport > :slotted(p) { padding: .5rem .65rem; }
.file-tree { list-style: none; padding: .5rem; }
input[type="search"], .tree-scope, .tree-location { font-size: .875rem; }
.tree-crumbs, .tree-crumbs li { display: flex; align-items: baseline; min-width: 0; }
.tree-crumbs { flex-wrap: wrap; gap: .25rem; padding: 0; list-style: none; }
.tree-crumbs li { gap: .25rem; overflow-wrap: anywhere; }
.tree-crumb { min-height: 0; padding: 0; background: transparent; border: 0; color: var(--link); line-height: inherit; text-align: start; }
.tree-crumb:hover { text-decoration: underline; }
@media (pointer: coarse) {
  .tree-crumb { min-height: 2.75rem; }
}
</style>
