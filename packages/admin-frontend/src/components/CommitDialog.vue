<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue'
import type { CommitVersions } from '@albaz/schema'
import type { VersionChoice } from '../commit'
import { useAdminI18n } from '../i18n'

const props = defineProps<{ title: string, custom: boolean, defaultMessage?: string, choices?: VersionChoice[] }>()
const emit = defineEmits<{ cancel: [], confirm: [message?: string, versions?: CommitVersions] }>()
const selected = ref(new Map<string, CommitVersions[number]['version']>())
const ready = computed(() => (! props.custom || !! message.value.trim()) && ! props.choices?.some(file => ! selected.value.has(file.path)))
const { t } = useAdminI18n()
const dialog = useTemplateRef('dialog')
const name = useId()
const message = ref('')
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())

const confirm = () => {
  if (! ready.value) return
  const versions = props.choices?.map(({ path }) => ({ path, version: selected.value.get(path)! }))
  emit('confirm', props.custom ? message.value.trim() : undefined, versions?.length ? versions : undefined)
}
</script>

<template>
  <Teleport to="body">
  <dialog ref="dialog" class="commit-dialog" :aria-labelledby="name" @cancel.prevent="emit('cancel')">
    <form class="fields" @submit.prevent="confirm">
      <h2 :id="name">{{ title }}</h2>
      <slot />
      <template v-if="choices?.length">
        <div>
          <p>{{ t('chooseVersion') }}</p>
          <small class="muted">{{ t('keepUnstaged') }}</small>
        </div>
        <div v-for="file in choices" :key="file.path" class="choice">
          <code>{{ file.label ?? file.path }}</code>
          <div class="button-group" role="group" :aria-label="file.label ?? file.path">
            <button v-for="version in ['staged','worktree'] as const" :key="version" type="button"
              :disabled="version === 'worktree' && file.unchanged" :aria-pressed="selected.get(file.path) === version"
              @click="selected.set(file.path, version)">{{ t(version === 'staged' ? 'stagedVersion' : 'allDiff') }}</button>
          </div>
        </div>
      </template>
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
        <button type="submit" class="primary" :disabled="! ready">{{ title }}</button>
      </div>
    </form>
  </dialog>
  </Teleport>
</template>

<style scoped>
.commit-dialog { width: min(28rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); margin: auto; padding: 1.25rem; border: 1px solid var(--border); border-radius: .4rem; color: var(--color-fg); background: var(--surface); overflow-wrap: anywhere; }
.commit-dialog::backdrop { background: rgb(0 0 0 / .65); }
.dialog-actions { justify-content: end; }
.choice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4rem; }
.choice button { font-size: .875rem; }
.message-preview { margin: 0; white-space: pre-wrap; }
</style>
