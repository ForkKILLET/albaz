<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue'
import { useAdminI18n } from '../i18n'

const props = defineProps<{ title: string, custom: boolean, defaultMessage?: string }>()
const emit = defineEmits<{ cancel: [], confirm: [message?: string] }>()
const { t } = useAdminI18n()
const dialog = useTemplateRef('dialog')
const name = useId()
const message = ref('')
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())

const confirm = () => {
  if (! props.custom || message.value.trim()) emit('confirm', props.custom ? message.value.trim() : undefined)
}
</script>

<template>
  <Teleport to="body">
  <dialog ref="dialog" class="commit-dialog" :aria-labelledby="name" @cancel.prevent="emit('cancel')">
    <form class="fields" @submit.prevent="confirm">
      <h2 :id="name">{{ title }}</h2>
      <slot />
      <label v-if="custom">{{ t('commitMessage') }}
        <textarea v-if="defaultMessage?.includes('\n')" v-model="message" :placeholder="defaultMessage" rows="5" required autofocus />
        <input v-else v-model="message" :placeholder="defaultMessage" required autofocus />
      </label>
      <div v-else-if="defaultMessage" class="muted">
        <p>{{ t('commitMessage') }}:</p>
        <pre class="message-preview"><code>{{ defaultMessage }}</code></pre>
      </div>
      <div class="actions dialog-actions">
        <button type="button" :autofocus="! custom" @click="emit('cancel')">{{ t('cancel') }}</button>
        <button type="submit" class="primary" :disabled="custom && ! message.trim()">{{ title }}</button>
      </div>
    </form>
  </dialog>
  </Teleport>
</template>

<style scoped>
.commit-dialog { width: min(28rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 1px solid var(--border); border-radius: .4rem; color: var(--color-fg); background: var(--surface); overflow-wrap: anywhere; }
.commit-dialog::backdrop { background: rgb(0 0 0 / .65); }
.dialog-actions { justify-content: end; }
.message-preview { margin: 0; white-space: pre-wrap; }
</style>
