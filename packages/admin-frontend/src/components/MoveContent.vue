<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ManifestRelativePath } from '@albaz/schema'
import type { ContentMovePlan } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import CommitDialog from './CommitDialog.vue'

const props = defineProps<{ postId: string, sourcePath: string, disabled?: boolean }>()
const emit = defineEmits<{ moved: [] }>()
const moving = defineModel<boolean>('moving', { required: true })
const { client, notice } = useAdmin()
const { t, n, message, describeError } = useAdminI18n()
const destination = ref('')
const open = ref(false)
const loading = ref(false)
const confirming = ref(false)
const plan = shallowRef<ContentMovePlan>()
const error = shallowRef<UiMessage>()
onBeforeRouteLeave(() => ! moving.value)
onBeforeRouteUpdate(() => ! moving.value)
watch(destination, () => { plan.value = undefined; error.value = undefined })
watch(() => props.disabled, disabled => { if (disabled) confirming.value = false })

const start = () => {
  destination.value = props.sourcePath
  plan.value = undefined
  error.value = undefined
  open.value = true
}

const prepare = async () => {
  if (props.disabled || loading.value || moving.value) return
  const path = ManifestRelativePath.safeParse(destination.value)
  if (! path.success) {
    error.value = message('invalidPath')
    return
  }
  loading.value = true
  error.value = undefined
  plan.value = undefined
  try { plan.value = await client.planMove(props.postId, path.data) }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const move = async () => {
  confirming.value = false
  if (props.disabled || ! plan.value || moving.value) return
  const { destinationPath, manifestRevision, contentRevisions } = plan.value
  moving.value = true
  error.value = undefined
  try {
    await client.moveContent(props.postId, { destinationPath, manifestRevision, contentRevisions, commit: false })
    notice.value = message('contentMoved', { path: destinationPath })
    open.value = false
    emit('moved')
  }
  catch (cause) {
    plan.value = undefined
    error.value = cause instanceof ApiError && cause.code === 'revision_conflict' ? message('movePlanChanged') : describeError(cause)
  }
  finally { moving.value = false }
}
</script>

<template>
  <section class="fields move-content" :aria-label="t('moveContent')">
    <button v-if="! open" type="button" class="move-trigger" :disabled="disabled" @click="start">{{ t('moveContent') }}</button>
    <template v-else>
      <h2>{{ t('moveContent') }}</h2>
      <p class="muted">{{ t('moveContentHelp') }}</p>
      <label>{{ t('destinationPath') }}<input v-model="destination" :disabled="loading || moving" spellcheck="false" @keydown.enter.prevent="prepare" /></label>
      <p v-if="error" class="error" role="alert">{{ error() }}</p>
      <div class="actions">
        <button type="button" :disabled="disabled || loading || moving || ! destination || destination === sourcePath" @click="prepare">{{ t(loading ? 'loading' : 'reviewMove') }}</button>
        <button type="button" :disabled="loading || moving" @click="open = false">{{ t('cancel') }}</button>
      </div>
      <template v-if="plan">
        <p class="actions text-row"><code>{{ plan.sourcePath }}</code><span aria-hidden="true">→</span><code>{{ plan.destinationPath }}</code></p>
        <ul v-if="plan.warnings.length">
          <li v-for="(warning, index) in plan.warnings" :key="index">{{ warning }}</li>
        </ul>
        <details v-for="post in plan.affectedPosts.filter(post => post.rewrittenLinks)" :key="post.id">
            <summary><code>{{ post.destinationPath }}</code> · {{ t('rewrittenLinks', { count: n(post.rewrittenLinks) }) }}</summary>
            <div class="move-diff">
              <div><h3>{{ t('beforeMove') }}</h3><pre tabindex="0">{{ post.before }}</pre></div>
              <div><h3>{{ t('afterMove') }}</h3><pre tabindex="0">{{ post.after }}</pre></div>
            </div>
        </details>
        <button type="button" class="primary move-trigger" :disabled="disabled || moving" @click="confirming = true">{{ t(moving ? 'movingContent' : 'moveContent') }}</button>
      </template>
    </template>
    <CommitDialog v-if="confirming && plan" :title="t('moveContent')" :custom="false" @cancel="confirming = false" @confirm="move">
      <p>{{ t('confirmContentMove', { path: plan.destinationPath }) }}</p>
    </CommitDialog>
  </section>
</template>

<style scoped>
.move-content { border: 1px solid var(--border); border-radius: .3rem; padding: 1rem; margin-top: .75rem; overflow-wrap: anywhere; }
.move-trigger { align-self: start; }
summary { cursor: pointer; }
.move-diff { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; margin-top: .5rem; }
pre { background: var(--input); padding: .65rem; white-space: pre-wrap; max-height: 20rem; overflow: auto; }
@media (max-width: 650px) { .move-diff { grid-template-columns: minmax(0, 1fr); } }
</style>
