<script setup lang="ts">
import { computed, provide, useTemplateRef } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import Await from '#comp/utils/Await.vue'
import { kHeaderEl, kPostStore, mustInject } from '#util/injections'

const header = useTemplateRef('header')

const route = useRoute()
const blogStore = mustInject(kPostStore)
const manifest = blogStore.getManifest()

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
  <div class="root">
    <main>
      <div class="crumb">
        <template v-for="{ segment, path, isLeaf } of crumbs">
          <RouterLink :to="path">{{ segment }}</RouterLink>
          <span v-if="! isLeaf" class="crumb-slash">/</span>
        </template>
      </div>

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
}

.crumb-slash {
  margin: 0 .25em;
}

main {
  height: 100%;
  box-sizing: border-box;
  padding: .5rem 2rem;
  background-color: #2c2c2c;
  overflow-y: auto;
  scrollbar-width: none;
}

header {
  margin: 2rem 0;
}

.blog-footer {
  margin-top: 3rem;
  padding: 1rem 0 .5rem;
  border-top: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  font-size: .875rem;
  text-align: center;
  opacity: .75;
}

@media (orientation: landscape) {
  main {
    width: max(50vw, 500px);
  }
}

@media (orientation: portrait) {
  main {
    width: 100vw;
  }
}
</style>
