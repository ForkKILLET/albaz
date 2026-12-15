<script setup lang="ts">
import type { PostMeta } from '@albaz/schema'
import { filterPosts, postTagChoices } from '@albaz/frontend-shared/post-filters'
import PostFilters from '@albaz/frontend-shared/PostFilters.vue'
import PostMetaV from '#comp/entities/PostMetaV.vue'
import { computed, ref, useId, useTemplateRef } from 'vue'

const props = defineProps<{
  folder?: string
  posts: PostMeta[]
}>()

const query = ref('')
const selectedTags = ref<string[]>([])
const filtersOpen = ref(false)
const filtersId = useId()
const filterToggle = useTemplateRef('filterToggle')
const folderPosts = computed(() => {
  const { posts, folder } = props
  if (! folder) return posts
  return posts.filter(post => post.route.path.startsWith(folder))
})
const tagChoices = computed(() => postTagChoices(folderPosts.value))
const activeCount = computed(() => selectedTags.value.length + Number(!! query.value.trim()))
const postsFiltered = computed(() => filterPosts(folderPosts.value, query.value, selectedTags.value))
const reset = () => {
  query.value = ''
  selectedTags.value = []
  filterToggle.value?.focus()
}
</script>

<template>
  <div class="post-list">
    <div class="filter-toolbar">
      <p aria-live="polite">
        {{ activeCount ? $t('filterResults', { count: postsFiltered.length, total: folderPosts.length })
          : folder ? $t('postCountInFolder', { count: folderPosts.length, folder }) : $t('postCount', { count: folderPosts.length }) }}
      </p>
      <div v-if="folderPosts.length" class="filter-actions">
        <button ref="filterToggle" type="button" class="field-action" :aria-expanded="filtersOpen" :aria-controls="filtersId"
          :aria-label="activeCount ? $t('activeFilters', { count: activeCount }) : undefined" @click="filtersOpen = ! filtersOpen">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
            <path d="M1.5 2.5h13L9.5 8v4.5l-3 1V8z" />
          </svg>
          {{ $t('filters') }} <span v-if="activeCount" class="count-badge">{{ $n(activeCount) }}</span>
        </button>
        <button v-if="activeCount && filtersOpen" type="button" class="field-action" :aria-label="$t('resetFilters')" @click="reset">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
            <path d="m1.5 10 8-8 5 5L8 13.5H5zM5 6.5l5 5m-2 2h7" />
          </svg>
          {{ $t('clear') }}
        </button>
      </div>
    </div>
    <div v-if="folderPosts.length" v-show="filtersOpen" :id="filtersId" class="filter-fields">
      <PostFilters v-model:search="query" v-model:tags="selectedTags" :choices="tagChoices" :locale="$i18n.locale"
        :labels="{ search: $t('search'), searchPlaceholder: $t('searchPlaceholder'), tags: $t('tags'), placeholder: $t('filterByTag'),
          remove: tag => $t('removeTag', { tag }), suggestions: $t('tagSuggestions'), noMatches: $t('noMatchingTags'), clear: $t('clearTagFilters') }" />
    </div>

    <div class="post-list-entries">
      <PostMetaV v-for="post of postsFiltered" :key="post.id" :post="post" flavor="entry" />
    </div>
  </div>
</template>

<style scoped>
.post-list {
  display: flex;
  flex-direction: column;
  gap: .5rem;
}

.post-list-entries {
  text-align: left;
}
.filter-toolbar { display: flex; align-items: center; justify-content: space-between; gap: .35rem .75rem; }
.filter-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: .35rem; margin-inline-start: auto; font-size: .875rem; }
.filter-toolbar p { min-width: 0; overflow-wrap: anywhere; }
.filter-actions { flex: none; }
.filter-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .75rem; margin-top: .4rem; }
@media (max-width: 38rem) { .filter-fields { grid-template-columns: minmax(0, 1fr); } }
</style>
