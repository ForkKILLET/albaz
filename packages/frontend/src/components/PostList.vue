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
        <button ref="filterToggle" type="button" class="filter-toggle" :aria-expanded="filtersOpen" :aria-controls="filtersId" @click="filtersOpen = ! filtersOpen">
          {{ activeCount ? $t('activeFilters', { count: activeCount }) : $t('filters') }}
        </button>
        <button v-if="activeCount && filtersOpen" type="button" class="filter-button" @click="reset">{{ $t('resetFilters') }}</button>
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
.filter-toggle { display: inline-flex; align-items: center; gap: .5em; min-height: var(--control-height); border: 0; padding: 0 .25em; background: transparent; color: var(--link); font: inherit; cursor: pointer; }
.filter-toggle::before { content: ''; width: .45em; height: .45em; flex: none; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
.filter-toggle[aria-expanded="true"]::before { transform: translateY(-.1em) rotate(45deg); }
.filter-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .75rem; margin-top: .4rem; }
@media (max-width: 38rem) { .filter-fields { grid-template-columns: minmax(0, 1fr); } }
</style>
