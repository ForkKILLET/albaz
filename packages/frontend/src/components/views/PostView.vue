<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import z from 'zod'

import BaseView from '#comp/BaseView.vue'
import Await from '#comp/utils/Await.vue'
import PostContentV from '#comp/entities/PostContentV.vue'
import PostMetaV from '#comp/entities/PostMetaV.vue'
import { kPostStore, mustInject } from '#util/injections'

const route = useRoute()
const blogStore = mustInject(kPostStore)

const Params = z.object({
  routePath: z.string(),
})
const params = computed(() => Params.parse(route.params))
</script>

<template>
  <BaseView>
    <template #header>
      <Await :promise="blogStore.getPostMeta(params.routePath)" #="{ data: meta }">
        <PostMetaV :post="meta" flavor="title" />
      </Await>
    </template>

    <Await :promise="blogStore.getPostContent(params.routePath)" #="{ data: content }">
      <PostContentV :content="content" />
    </Await>
  </BaseView>
</template>
