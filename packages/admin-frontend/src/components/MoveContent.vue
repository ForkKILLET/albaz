<script setup lang="ts">
import { nextTick, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ManifestRelativePath } from '@albaz/schema'
import type { ContentMovePlan } from '@albaz/admin-core/models'
import { ApiError } from '../api'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import UnifiedDiff from './UnifiedDiff.vue'

const props = defineProps<{ postId: string, sourcePath: string, disabled?: boolean }>()
const emit = defineEmits<{ moved: [] }>()
const moving = defineModel<boolean>('moving', { required: true })
const { client, notice } = useAdmin()
const { t, n, message, describeError } = useAdminI18n()
const destination = ref('')
const dialog = useTemplateRef('dialog')
const destinationInput = useTemplateRef('destinationInput')
const reviewHeading = useTemplateRef('reviewHeading')
const headingId = useId()
const loading = ref(false)
const plan = shallowRef<ContentMovePlan>()
const error = shallowRef<UiMessage>()
onBeforeRouteLeave(() => ! moving.value)
onBeforeRouteUpdate(() => ! moving.value)
watch(destination, () => { plan.value = undefined; error.value = undefined })

const start = () => {
  destination.value = props.sourcePath
  plan.value = undefined
  error.value = undefined
  dialog.value?.showModal()
}

const prepare = async () => {
  if (props.disabled || loading.value || moving.value || destination.value === props.sourcePath) return
  const path = ManifestRelativePath.safeParse(destination.value)
  if (! path.success) {
    error.value = message('invalidPath')
    return
  }
  loading.value = true
  error.value = undefined
  plan.value = undefined
  try {
    plan.value = await client.planMove(props.postId, path.data)
    await nextTick()
    reviewHeading.value?.focus({ preventScroll: true })
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
}

const move = async () => {
  if (props.disabled || ! plan.value || moving.value) return
  const { destinationPath, manifestRevision, contentRevisions } = plan.value
  moving.value = true
  error.value = undefined
  try {
    await client.moveContent(props.postId, { destinationPath, manifestRevision, contentRevisions, commit: false })
    notice.value = message('contentMoved', { path: destinationPath })
    dialog.value?.close()
    emit('moved')
  }
  catch (cause) {
    plan.value = undefined
    error.value = cause instanceof ApiError && cause.code === 'revision_conflict' ? message('movePlanChanged') : describeError(cause)
  }
  finally { moving.value = false }
}

const changeDestination = async () => {
  plan.value = undefined
  await nextTick()
  destinationInput.value?.focus()
}

const cancel = () => {
  if (! loading.value && ! moving.value) dialog.value?.close()
}
</script>

<template>
  <button type="button" class="move-trigger" :aria-label="t('moveContent')" aria-haspopup="dialog" :disabled="disabled" @click="start">{{ t('moveContentShort') }}</button>
  <Teleport to="body">
    <dialog ref="dialog" class="move-dialog" :aria-labelledby="headingId" @cancel.prevent="cancel">
      <form class="fields" @submit.prevent="prepare">
        <h2 :id="headingId">{{ t('moveContent') }}</h2>
        <p v-if="error" class="error" role="alert">{{ error() }}</p>
        <template v-if="plan">
          <p ref="reviewHeading" class="actions text-row" tabindex="-1"><code>{{ plan.sourcePath }}</code><span aria-hidden="true">→</span><code>{{ plan.destinationPath }}</code></p>
          <p class="muted">{{ t('confirmContentMove', { path: plan.destinationPath }) }}</p>
          <ul v-if="plan.warnings.length">
            <li v-for="(warning, index) in plan.warnings" :key="index">{{ warning }}</li>
          </ul>
          <details v-for="post in plan.affectedPosts.filter(post => post.rewrittenLinks)" :key="post.id">
            <summary><code>{{ post.destinationPath }}</code> · {{ t('rewrittenLinks', { count: n(post.rewrittenLinks) }) }}</summary>
            <UnifiedDiff class="move-diff" :label="post.destinationPath" :before="post.before" :after="post.after" />
          </details>
          <div class="actions move-actions">
            <button type="button" :disabled="moving" @click="changeDestination">{{ t('changeMoveDestination') }}</button>
            <button type="button" :disabled="moving" @click="cancel">{{ t('cancel') }}</button>
            <button type="button" class="primary" :disabled="disabled || moving" @click="move">{{ t(moving ? 'movingContent' : 'moveContent') }}</button>
          </div>
        </template>
        <template v-else>
          <p class="muted">{{ t('moveContentHelp') }}</p>
          <label>{{ t('destinationPath') }}<input ref="destinationInput" v-model="destination" :disabled="loading || moving" spellcheck="false" autofocus /></label>
          <div class="actions move-actions">
            <button type="button" :disabled="loading || moving" @click="cancel">{{ t('cancel') }}</button>
            <button type="submit" class="primary" :disabled="disabled || loading || moving || ! destination || destination === sourcePath">{{ t(loading ? 'loading' : 'reviewMove') }}</button>
          </div>
        </template>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.move-trigger { justify-self: start; white-space: nowrap; }
.move-dialog { width: min(44rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 0; border-radius: .4rem; color: var(--color-fg); background: var(--surface); overflow-wrap: anywhere; }
.move-dialog::backdrop { background: rgb(0 0 0 / .65); }
.move-dialog ul { padding-inline-start: 1.25rem; }
.move-actions { justify-content: end; }
summary { cursor: pointer; }
.move-diff { margin-block-start: .5rem; }
</style>
