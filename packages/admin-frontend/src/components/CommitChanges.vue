<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import type { CommitChanges } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import { postLocation } from '../post-route'
import CommitFileDiff from './CommitFileDiff.vue'
import MetadataDiff from './MetadataDiff.vue'

const props = defineProps<{ hash: string, postId?: string, focusedPost?: string }>()
const { client, snapshot } = useAdmin()
const { t, describeError } = useAdminI18n()
const changes = shallowRef<CommitChanges>()
const error = shallowRef<UiMessage>()
const posts = computed(() => changes.value?.posts.filter(post => ! props.postId || post.id === props.postId) ?? [])
const routes = computed(() => new Map(snapshot.value?.manifest.posts.map(post => [post.id, post.route.path])))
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
      <p v-if="! posts.length && (postId || ! changes.otherFiles.length && ! changes.manifest)" class="muted">{{ t('diffNoChanges') }}</p>
      <section v-for="post in posts" :key="post.id" class="fields article-change" :aria-label="post.title">
        <div v-if="! postId" class="actions article-heading">
          <strong>{{ post.title }}</strong>
          <span v-if="post.id === focusedPost" class="muted">{{ t('publicationFocusedPost') }}</span>
          <RouterLink v-if="routes.has(post.id)" :to="postLocation(routes.get(post.id)!)">{{ t('openPost') }}</RouterLink>
        </div>
        <MetadataDiff v-if="post.metadataChanged" :before="post.before" :after="post.after" />
        <section v-if="post.files.length" class="fields diff-section" :aria-label="t('contentDiff')">
          <strong>{{ t('contentDiff') }}</strong>
          <CommitFileDiff v-for="file in post.files" :key="file.path" :hash="hash" :file="file" />
        </section>
      </section>
      <template v-if="! postId">
        <MetadataDiff v-if="changes.blog" :before="changes.blog.before" :after="changes.blog.after" :label="t('settingsBlog')" />
        <section v-if="changes.manifest" class="fields diff-section" :aria-label="t('indexDiff')">
          <strong>{{ t('indexDiff') }}</strong>
          <CommitFileDiff :hash="hash" :file="changes.manifest" />
        </section>
      </template>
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
.article-change { gap: .65rem; }
.diff-section { gap: .35rem; }
.article-heading a { margin-inline-start: auto; }
summary { cursor: pointer; }
details[open] > summary { margin-block-end: .45rem; }
.other-files > details { margin-block: .4rem; margin-inline-start: .75rem; }
</style>
