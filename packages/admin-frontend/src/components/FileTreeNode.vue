<script setup lang="ts">
import { useId } from 'vue'
import type { FileNode } from '../file-tree'

defineProps<{
  node: FileNode
  activePath?: string
  selectedPath?: string
  expanded: (node: FileNode) => boolean
  disclosureLabel: (node: FileNode) => string
}>()
defineSlots<{ default(props: { path: string }): unknown }>()
const label = useId()
</script>

<template>
  <li role="treeitem" :data-path="node.path" :tabindex="activePath === node.path ? 0 : -1"
    :aria-labelledby="label" :aria-selected="selectedPath === node.path" :aria-expanded="node.children ? expanded(node) : undefined">
    <!-- Let the click handler check the previous selection before applying pointer focus. -->
    <div class="file-tree-row" data-tree-row @mousedown.left.prevent>
      <button v-if="node.children" type="button" tabindex="-1" class="disclosure" data-disclosure
        :aria-label="disclosureLabel(node)" :aria-expanded="expanded(node)" />
      <span v-else aria-hidden="true"></span>
      <span :id="label" class="file-tree-label" :title="node.path">
        <code v-if="node.highlights">
          <component :is="part.hit ? 'mark' : 'span'" v-for="part in node.highlights" :key="part.start">{{ part.text }}</component>
        </code>
        <code v-else>{{ node.name }}</code>
        <slot v-if="! node.children" :path="node.path" />
      </span>
    </div>
    <ul v-if="node.children && expanded(node)" role="group">
      <FileTreeNode v-for="child in node.children" :key="child.path" :node="child" :active-path="activePath"
        :selected-path="selectedPath" :expanded="expanded" :disclosure-label="disclosureLabel">
        <template #default="{ path }"><slot :path="path" /></template>
      </FileTreeNode>
    </ul>
  </li>
</template>

<style scoped>
li, ul { list-style: none; padding: 0; }
ul { padding-inline-start: 1rem; }
li:focus { outline: none; }
.file-tree-row { display: grid; grid-template-columns: 1.5rem minmax(0, 1fr); align-items: center; align-content: center; gap: .35rem; min-block-size: 2rem; padding: .2rem .45rem; line-height: 1.4; border-radius: .25rem; cursor: pointer; }
.file-tree-row:hover:where(:not(:has(> .disclosure:hover))) { background: color-mix(in srgb, var(--color-fg) 6%, transparent); }
li:is(:focus, [aria-selected="true"]) > .file-tree-row { background: var(--accent-soft); outline: 1px solid var(--color-primary); outline-offset: -1px; }
.disclosure { min-block-size: 1.5rem; padding: 0; border: 0; background: transparent; }
.disclosure::before, .disclosure::after { inset-inline-start: 50%; }
/* The visible monospace glyphs sit slightly above the center of the line box. */
.file-tree-label { display: flex; flex-wrap: wrap; align-items: baseline; gap: .35rem; min-width: 0; overflow-wrap: anywhere; translate: 0 .1em; }
mark { background: color-mix(in srgb, var(--warning) 28%, transparent); color: var(--color-fg); border-radius: .15em; }
@media (pointer: coarse) {
  .file-tree-row { grid-template-columns: 2.75rem minmax(0, 1fr); min-block-size: 2.75rem; padding-block: 0; }
  .disclosure { min-block-size: 2.75rem; }
}
</style>
