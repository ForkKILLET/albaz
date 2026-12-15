<script setup lang="ts">
import { computed, provide, ref, useTemplateRef } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import Favicon from '@albaz/frontend-shared/Favicon.vue'

import Await from '#comp/utils/Await.vue'
import { kHeaderEl, kPostStore, mustInject } from '#util/injections'

const header = useTemplateRef('header')

const route = useRoute()
const blogStore = mustInject(kPostStore)
const favicon = ref<string>()
const manifest = blogStore.getManifest().then(data => {
  if (data.blog.favicon) favicon.value = blogStore.resolveFavicon(data.blog.favicon)
  return data
})

interface Crumb {
  segment: string
  path: string
  isLeaf: boolean
}

const crumbs = computed(() => route.path
  .split('/')
  .filter((segment, index) => ! index || segment)
  .reduce<Crumb[]>((crumbs, segment, index, { length }) => {
    const prevPath = crumbs.at(-1)?.path ?? ''
    const isLeaf = index === length - 1
    crumbs.push({
      segment: index ? segment : '~',
      path: `${prevPath}${segment}${isLeaf ? '' : '/'}`,
      isLeaf,
    })
    return crumbs
  }, [])
)

provide(kHeaderEl, header)
</script>

<template>
  <Favicon :href="favicon" />
  <div class="root">
    <main>
      <nav class="crumb" aria-label="Breadcrumb">
        <template v-for="{ segment, path, isLeaf } of crumbs" :key="path">
          <RouterLink :to="path">{{ segment }}</RouterLink>
          <span v-if="! isLeaf" class="crumb-slash">/</span>
        </template>
      </nav>

      <header ref="header"></header>

      <RouterView />

      <Await :promise="manifest">
        <template #default="{ data }">
          <footer
            v-if="data.blog.footer?.html"
            class="blog-footer"
            v-html="data.blog.footer.html"
          ></footer>
        </template>
        <template #fallback></template>
        <template #catch></template>
      </Await>
    </main>
  </div>
</template>

<style scoped>
.root {
  display: flex;
  justify-content: center;
  align-items: center;

  width: 100vw;
  height: 100vh;
}

.crumb {
  text-align: left;
  font-family: ui-monospace, monospace;
  font-size: .9rem;
  padding-bottom: .75rem;
  border-bottom: 1px solid var(--border);
}

.crumb-slash {
  margin: 0 .25em;
}

main {
  height: 100%;
  box-sizing: border-box;
  padding: .85rem clamp(1rem, 4vw, 2rem);
  background-color: var(--surface);
  overflow-y: auto;
  scrollbar-width: none;
}

header {
  margin: 2rem 0;
}

.blog-footer {
  margin-top: 3rem;
  padding: 1rem 0 .5rem;
  font-size: .875rem;
  text-align: center;
  color: var(--muted);
}

main { width: min(100%, max(50vw, 36rem)); }
/* Allow a default A4 Typst page at reading size plus the main gutters. */
main:has(.typst-doc, .typst-loading) { width: min(100%, max(50vw, 59rem)); }
</style>
