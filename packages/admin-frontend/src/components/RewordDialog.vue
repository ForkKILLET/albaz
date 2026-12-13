<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef } from 'vue'
import type { CommitRewordPlan, CommitRewordResult } from '@albaz/admin-core/models'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ hash: string }>()
const emit = defineEmits<{ cancel: [], done: [result: CommitRewordResult] }>()
const { t, n, describeError } = useAdminI18n()
const { client } = useAdmin()
const dialog = useTemplateRef('dialog')
const title = useId()
const plan = shallowRef<CommitRewordPlan>()
const error = shallowRef<UiMessage>()
const busy = ref(false)
const loading = ref(true)
const automatic = ref(false)
const manual = ref('')
const preview = computed(() => plan.value?.suggestion)
const canSave = computed(() => !! plan.value && ! busy.value && (automatic.value ? !! preview.value && preview.value !== plan.value.message : !! manual.value.trim() && manual.value.trim() !== plan.value.message))

onMounted(async () => {
  dialog.value?.showModal()
  try {
    plan.value = await client.planReword(props.hash)
    manual.value = plan.value.message
    automatic.value = !! preview.value && preview.value !== plan.value.message
  }
  catch (cause) { error.value = describeError(cause) }
  finally { loading.value = false }
})
onBeforeUnmount(() => dialog.value?.close())

const reword = async () => {
  if (! plan.value || ! canSave.value) return
  const { branch, head } = plan.value
  busy.value = true
  error.value = undefined
  try { emit('done', await client.reword(props.hash, { branch, head, ...(automatic.value ? {} : { message: manual.value }) })) }
  catch (cause) { error.value = describeError(cause) }
  finally { busy.value = false }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="reword-dialog" :aria-labelledby="title" @cancel.prevent="! busy && emit('cancel')">
      <form class="fields" @submit.prevent="reword">
        <h2 :id="title">{{ t('rewordCommit') }} <code>{{ hash.slice(0, 8) }}</code></h2>
        <p v-if="loading" role="status">{{ t('loading') }}</p>
        <p v-if="error" class="error" role="alert">{{ error() }}</p>
        <template v-if="plan">
          <p>{{ t('rewordWarning', { count: n(plan.count) }, plan.count) }}</p>
          <fieldset :disabled="busy" class="fields reword-options">
            <legend>{{ t('rewordMode') }}</legend>
            <label><input v-model="automatic" type="radio" name="reword-mode" :value="true" :disabled="! plan.suggestion" />{{ t('rewordAutomatic') }}</label>
            <label><input v-model="automatic" type="radio" name="reword-mode" :value="false" />{{ t('rewordManual') }}</label>
          </fieldset>
          <label>{{ t('commitMessage') }}
            <textarea v-if="automatic" :value="preview" readonly rows="4" />
            <textarea v-else v-model="manual" :disabled="busy" maxlength="32768" required rows="4" />
          </label>
        </template>
        <div class="actions dialog-actions">
          <button type="button" autofocus :disabled="busy" @click="emit('cancel')">{{ t('cancel') }}</button>
          <button v-if="plan" class="primary" type="submit" :disabled="! canSave">{{ t(busy ? 'saving' : 'rewordConfirm') }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.reword-dialog { width: min(35rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 1px solid var(--border); border-radius: .4rem; color: var(--color-fg); background: var(--surface); overflow-wrap: anywhere; }
.reword-dialog::backdrop { background: rgb(0 0 0 / .65); }
.reword-options { flex-direction: row; flex-wrap: wrap; gap: .5rem 1rem; border: 0; padding: 0; }
.reword-options label { flex-direction: row; align-items: center; min-height: var(--control-height); }
.reword-options input { width: auto; min-height: auto; accent-color: var(--color-primary); }
.reword-dialog textarea { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.dialog-actions { justify-content: end; }
</style>
