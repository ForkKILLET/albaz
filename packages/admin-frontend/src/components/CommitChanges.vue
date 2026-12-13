<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import type { CommitChanges } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import { postLocation } from '../post-route'
import CommitFileDiff from './CommitFileDiff.vue'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{ hash: string, postId?: string, focusedPost?: string }>()
const { client, snapshot } = useAdmin()
const { t, describeError } = useAdminI18n()
const changes = shallowRef<CommitChanges>()
const error = shallowRef<UiMessage>()
const posts = computed(() => changes.value?.posts.filter(post => ! props.postId || post.id === props.postId) ?? [])
const routes = computed(() => new Map(snapshot.value?.manifest.posts.map(post => [post.id, post.route.path])))
const metadata = (post?: CommitChanges['posts'][number]['before']) => post && JSON.stringify(post, null, 2) + '\n'
onMounted(async () => {
  try { changes.value = await client.commitChanges(props.hash) }
  catch (cause) { error.value = describeError(cause) }
})
</script>

<template>
  <div class="fields commit-detail">
    <p v-if="error" class="error" role="alert">{{ error() }}</p>
    <p v-else-if="! changes" role="status">{{ t('loading') }}</p>
    <template v-else>
      <p v-if="! posts.length && (postId || ! changes.otherFiles.length)" class="muted">{{ t('diffNoChanges') }}</p>
      <section v-for="post in posts" :key="post.id" class="fields article-change" :aria-label="post.title">
        <div v-if="! postId" class="actions article-heading">
          <strong>{{ post.title }}</strong>
          <span v-if="post.id === focusedPost" class="muted">{{ t('publicationFocusedPost') }}</span>
          <RouterLink v-if="routes.has(post.id)" :to="postLocation(routes.get(post.id)!)">{{ t('openPost') }}</RouterLink>
        </div>
        <details v-if="post.metadataChanged">
          <summary>{{ t('metadata') }}</summary>
          <UnifiedDiff :label="t('metadata')" :before="metadata(post.before)" :after="metadata(post.after)" />
        </details>
        <CommitFileDiff v-for="file in post.files" :key="file.path" :hash="hash" :file="file" />
      </section>
      <details v-if="! postId && changes.otherFiles.length" :open="! posts.length || undefined" class="other-files">
        <summary>{{ t('commitOtherFiles') }}</summary>
        <CommitFileDiff v-for="file in changes.otherFiles" :key="file.path" :hash="hash" :file="file" />
      </details>
      <RouterLink v-if="postId" :to="{ name: 'versions', query: { view: 'history', commit: hash } }">{{ t('openWholeCommit') }}</RouterLink>
    </template>
  </div>
</template>

<style scoped>
.commit-detail { margin-block-start: .65rem; padding-inline-start: .75rem; border-inline-start: 1px solid var(--border); }
.article-change { gap: .4rem; }
.article-heading a { margin-inline-start: auto; }
summary { cursor: pointer; }
details[open] > summary { margin-block-end: .45rem; }
.other-files > details { margin-block: .4rem; margin-inline-start: .75rem; }
</style>
