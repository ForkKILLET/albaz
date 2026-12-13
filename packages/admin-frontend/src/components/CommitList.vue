<script setup lang="ts" generic="T extends VersionCommit">
import type { VersionCommit } from '@albaz/admin-core/models'
import { useAdminI18n } from '../i18n'

defineProps<{ commits: readonly T[], highlighted?: readonly string[] }>()
const { d } = useAdminI18n()
</script>

<template>
  <ol class="commit-list">
    <li v-for="commit in commits" :key="commit.hash" :class="{ highlighted: highlighted?.includes(commit.hash) }">
      <div class="commit-row">
        <div>
          <div class="commit-subject">{{ commit.subject }}</div>
          <div class="actions text-row muted commit-meta">
            <code :title="commit.hash">{{ commit.hash.slice(0, 8) }}</code>
            <time :datetime="commit.date">{{ d(new Date(commit.date), 'datetime') }}</time>
            <slot name="badge" :commit="commit" />
          </div>
          <slot name="summary" :commit="commit" />
        </div>
        <div class="actions"><slot name="actions" :commit="commit" /></div>
      </div>
      <slot name="detail" :commit="commit" />
    </li>
  </ol>
</template>

<style scoped>
.commit-list { list-style: none; padding: 0; min-width: 0; }
.commit-list > li { padding: .75rem 0; border-block-start: 1px solid var(--border); overflow-wrap: anywhere; }
.commit-list > .highlighted { border-inline-start: 2px solid var(--color-primary); padding-inline-start: .65rem; }
.commit-row { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; }
.commit-row > div { min-width: 0; }
.commit-subject { font-weight: 500; }
.commit-meta { font-size: .85rem; }
</style>
