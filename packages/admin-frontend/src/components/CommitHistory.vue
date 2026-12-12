<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import type { PostVersionCommit } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ postId?: string }>()
const { client } = useAdmin()
const { t, d, describeError } = useAdminI18n()
const commits = shallowRef<Array<Omit<PostVersionCommit, 'changes'> & { changes?: string[] }>>([])
const comparison = shallowRef<Awaited<ReturnType<typeof client.postDiff>>>()
const selected = ref<string>()
const loading = ref(true)
const comparing = ref(false)
const error = shallowRef<UiMessage>()

const changeLabels = {
  created: 'postCreated', removed: 'postRemoved', title: 'title', summary: 'summary', tags: 'tags',
  route: 'routePath', createdAt: 'created', updatedAt: 'updated', 'content.path': 'contentPath',
  'content.mediaType': 'mediaType', 'content.revision': 'content',
} as const
const fields = (changes: string[]) => changes.map(field => {
  const key = changeLabels[field as keyof typeof changeLabels]
  return key ? t(key) : field
}).join(' · ')

const load = async () => {
  loading.value = true
  error.value = undefined
  selected.value = undefined
  comparison.value = undefined
  try { commits.value = (await (props.postId ? client.postLog(props.postId) : client.gitLog())).commits }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const compare = async (hash: string) => {
  if (! props.postId) return
  selected.value = hash
  comparison.value = undefined
  error.value = undefined
  comparing.value = true
  try { comparison.value = await client.postDiff(props.postId, hash) }
  catch (cause) { error.value = describeError(cause) }
  finally { comparing.value = false }
}

onMounted(load)
</script>

<template>
  <section class="fields" :aria-label="t('commitHistory')">
    <div class="actions history-heading">
      <h2>{{ t('commitHistory') }}</h2>
      <button type="button" :disabled="loading || comparing" @click="load">{{ t('refresh') }}</button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="! commits.length && ! error" class="muted">{{ t('noCommits') }}</p>
    <ol v-else class="commit-list">
      <li v-for="commit in commits" :key="commit.hash">
        <div>
          <div class="commit-subject">{{ commit.subject }}</div>
          <div class="actions muted small"><code :title="commit.hash">{{ commit.hash.slice(0, 8) }}</code><time :datetime="commit.date">{{ d(new Date(commit.date), 'datetime') }}</time></div>
          <p v-if="commit.changes?.length" class="muted small">{{ fields(commit.changes) }}</p>
        </div>
        <button v-if="postId" type="button" :disabled="comparing" :aria-pressed="selected === commit.hash" @click="compare(commit.hash)">{{ t('compareWithSaved') }}</button>
      </li>
    </ol>
    <p v-if="comparing" role="status">{{ t('loading') }}</p>
    <section v-if="comparison" class="fields" :aria-label="t('compareWithSaved')">
      <div>
        <h2>{{ t('compareWithSaved') }}</h2>
        <p v-if="comparison.differences.length" class="muted">{{ fields(comparison.differences) }}</p>
        <p v-else-if="comparison.local && comparison.remote" class="muted">{{ t('noVersionDifferences') }}</p>
      </div>
      <div class="history-compare">
        <div v-for="(entry, side) in { remote: comparison.remote, local: comparison.local }" :key="side" class="fields">
          <h3>{{ t(side === 'remote' ? 'historicalVersion' : 'latestOnDisk') }} <code v-if="side === 'remote'">{{ selected?.slice(0, 8) }}</code></h3>
          <template v-if="entry">
            <details>
              <summary>{{ t('metadata') }}</summary>
              <pre>{{ JSON.stringify(entry.post, null, 2) }}</pre>
            </details>
            <pre>{{ entry.content.text }}</pre>
          </template>
          <p v-else class="muted">{{ t('postAbsentInVersion') }}</p>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.history-heading, .commit-list li { justify-content: space-between; }
.commit-list { list-style: none; padding: 0; }
.commit-list li { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; padding: .75rem 0; border-block-start: 1px solid var(--border); }
.commit-list li > div { min-width: 0; }
.commit-list button[aria-pressed="true"] { border-color: var(--color-primary); }
.commit-subject { overflow-wrap: anywhere; font-weight: 500; }
.small { font-size: .85rem; }
.history-compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.history-compare > div { border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; }
.history-compare summary { cursor: pointer; }
pre { background: var(--input); border-radius: .3rem; padding: .75rem; max-height: 26rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 650px) { .history-compare { grid-template-columns: minmax(0, 1fr); } }
</style>
