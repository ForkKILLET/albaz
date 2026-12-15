<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import z from 'zod'

import BaseView from '#comp/BaseView.vue'
import Await from '#comp/utils/Await.vue'
import Loading from '#comp/utils/Loading.vue'
import PostContentV from '#comp/entities/PostContentV.vue'
import PostMetaV from '#comp/entities/PostMetaV.vue'
import { kPostStore, mustInject } from '#util/injections'

const route = useRoute()
const blogStore = mustInject(kPostStore)

const Params = z.object({
  routePath: z.string(),
})
const params = computed(() => Params.parse(route.params))
const meta = computed(() => blogStore.getPostMeta(params.value.routePath))
const content = computed(() => blogStore.getPostContent(params.value.routePath))
const browserTypst = computed(() => blogStore.typst?.render === 'browser'
  && blogStore.postMetasByRoutePath.get(params.value.routePath)?.content.mediaType === 'text/typst')
</script>

<template>
  <BaseView>
    <template #header>
      <Await :promise="meta">
        <template #default="{ data }"><PostMetaV :post="data" flavor="title" /></template>
        <template #fallback></template>
        <template #catch></template>
      </Await>
    </template>

    <Await :promise="content">
      <template #fallback>
        <Loading v-if="blogStore.progress.has(params.routePath) || ! blogStore.manifest"
          :class="{ 'typst-loading': blogStore.progress.has(params.routePath) && browserTypst }"
          :progress="blogStore.progress.get(params.routePath)" />
      </template>
      <template #default="{ data }"><PostContentV :key="data.post.id" :content="data" /></template>
    </Await>
  </BaseView>
</template>
