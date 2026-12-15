<script setup lang="ts">
import Await from '#comp/utils/Await.vue'
import BaseView from '#comp/BaseView.vue'
import PostList from '#comp/PostList.vue'
import { kPostStore, mustInject } from '#util/injections'
import z from 'zod'
import { useRoute } from 'vue-router'
import { computed } from 'vue'

const route = useRoute()
const blogStore = mustInject(kPostStore)

const manifest = blogStore.getManifest()

const Params = z.object({
  folder: z.string().optional(),
})
const params = computed(() => Params.parse(route.params))
</script>

<template>
  <BaseView>
    <template #header>
      <Await :promise="manifest">
        <template #default="{ data }"><h1>{{ data.blog.title }}</h1></template>
        <template #fallback></template>
        <template #catch></template>
      </Await>
    </template>

    <Await :promise="manifest" #="{ data }">
      <PostList :key="params.folder ?? ''" :posts="data.posts" :folder="params.folder" />
    </Await>
  </BaseView>
</template>
