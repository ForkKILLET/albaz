<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { PostVersionComparison } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import IconButton from '../components/IconButton.vue'
import PostComparison from '../components/PostComparison.vue'

const props = defineProps<{ routePath: string }>()
const { snapshot, client } = useAdmin()
const { t, describeError, message } = useAdminI18n()
const post = computed(() => snapshot.value?.manifest.posts.find(post => post.route.path === props.routePath))
const comparison = shallowRef<PostVersionComparison>()
const error = shallowRef<UiMessage>()
const loading = ref(true)
const load = async (refresh = false) => {
  loading.value = true
  error.value = undefined
  comparison.value = undefined
  try {
    if (post.value) comparison.value = await client.deployedPostDiff(post.value.id, refresh)
    else error.value = message('postNotFound')
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}
onMounted(load)
</script>

<template>
  <div class="page-heading">
    <div>
      <RouterLink to="/">{{ t('backToPosts') }}</RouterLink>
      <h1>{{ t('compareWithLive') }}</h1>
      <p v-if="post" class="muted">{{ post.title }}</p>
    </div>
    <IconButton icon="sync" :label="t('refresh')" :disabled="loading || ! post" @click="load(true)" />
  </div>
  <p v-if="loading" role="status">{{ t('checkingDeployment') }}</p>
  <p v-else-if="error" class="error" role="alert">{{ error() }}</p>
  <PostComparison v-else-if="comparison" :comparison="comparison" :remote-label="t('onlineVersion')" />
</template>
