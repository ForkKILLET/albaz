<script setup lang="ts">
import type { PostMeta } from '@albaz/schema'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import Await from '#comp/utils/Await.vue'
import { kPostStore, mustInject } from '#util/injections'
import { renderMarkdown } from '@albaz/frontend-shared'

const props = defineProps<{
  source: string
  post: PostMeta
}>()

const route = useRoute()
const router = useRouter()
const blogStore = mustInject(kPostStore)
const htmlRoot = ref<HTMLElement | null>(null)

const postRouteHref = (routePath: string, suffix: string): string => (
  router.resolve(`/post/${routePath}${suffix}`).href
)

const rendered = computed(() => renderMarkdown(
  props.source,
  (href, kind) => blogStore.resolveContentHref(
    props.post,
    href,
    kind,
    postRouteHref,
  ),
))

const scrollToRouteFragment = async () => {
  if (! route.hash || ! htmlRoot.value) {
    return
  }

  await nextTick()
  let fragment = route.hash.slice(1)
  try {
    fragment = decodeURIComponent(fragment)
  }
  catch {
    return
  }

  const target = Array.from(htmlRoot.value.querySelectorAll<HTMLElement>('[id]'))
    .find(element => element.id === fragment)
  target?.scrollIntoView()
}

watch(htmlRoot, scrollToRouteFragment, { flush: 'post' })
watch(() => route.hash, scrollToRouteFragment, { flush: 'post' })
</script>

<template>
  <Await :promise="rendered">
    <template #fallback>
      <pre>{{ source }}</pre>
    </template>

    <template #="{ data: html }">
      <div ref="htmlRoot" v-html="html" class="html"></div>
    </template>
  </Await>
</template>

<style scoped>
.html :deep(p) {
  margin: 1rem 0;
}
</style>
