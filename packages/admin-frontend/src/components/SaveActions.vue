<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef } from 'vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import IconButton from './IconButton.vue'
import CommitDialog from './CommitDialog.vue'
import PendingAsset from './PendingAsset.vue'
import type { PendingItem, VersionChoice } from '../commit'
import type { CommitVersions } from '@albaz/schema'

const props = defineProps<{
  verb?: 'save' | 'createPost' | 'importPost'
  busy: boolean
  disabled: boolean
  commitDisabled?: boolean
  commitOnly: boolean
  committing: boolean
  compact?: boolean
  checkCommit?: () => boolean
  pending?: PendingItem[]
  choices?: VersionChoice[]
  assetDisabled?: boolean
}>()
const emit = defineEmits<{ save: [commit: boolean, summary?: string, versions?: CommitVersions], commit: [summary?: string, versions?: CommitVersions], asset: [path: string] }>()
const { capabilities, commitOnSave, customCommitMessage } = useAdmin()
const { t } = useAdminI18n()
const open = ref(false)
const confirming = ref<'save' | 'pending'>()
const root = useTemplateRef('root')
const trigger = useTemplateRef('trigger')
const panelId = useId()
const shouldCommit = computed(() => !! capabilities.value?.git && commitOnSave.value)
const verb = computed(() => props.verb ?? 'save')
const label = computed(() => t(props.committing ? 'committing' : props.busy ? 'saving' : props.commitOnly ? 'commit'
  : shouldCommit.value ? 'saveAndCommit' : verb.value))
const sizing = computed(() => [t(verb.value), t('saving'), ...(capabilities.value?.git
  ? [t('saveAndCommit'), ...(verb.value === 'save' ? [t('commit'), t('committing')] : [])] : [])])
const close = (focus = false) => {
  open.value = false
  if (focus) trigger.value?.$el.focus()
}
const outside = (event: Event) => {
  if (open.value && root.value && ! event.composedPath().includes(root.value)) close()
}
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
})
const submit = (summary?: string, versions?: CommitVersions) => {
  const pending = confirming.value === 'pending'
  confirming.value = undefined
  if (props.disabled || pending !== props.commitOnly) return
  if (pending) emit('commit', summary, versions)
  else emit('save', true, summary, versions)
}
const request = () => {
  close()
  if (props.disabled || props.commitDisabled || confirming.value) return
  if (! props.commitOnly && ! shouldCommit.value) return emit('save', false)
  if (props.checkCommit && ! props.checkCommit()) return
  confirming.value = props.commitOnly ? 'pending' : 'save'
  if (! customCommitMessage.value && ! props.choices?.length) submit()
}
defineExpose({ request, confirming })
</script>

<template>
  <div ref="root" class="save-actions" :class="{ 'with-options': capabilities?.git && ! compact }"
    @keydown.esc="event => { if (open) { event.stopPropagation(); event.preventDefault(); close(true) } }">
    <button type="button" class="primary stable-action" :disabled="disabled || commitDisabled" @click="request">
      <span v-for="size in sizing" :key="size" aria-hidden="true" class="action-sizer">{{ size }}</span>
      <span>{{ label }}</span>
    </button>
    <template v-if="capabilities?.git && ! compact">
      <IconButton ref="trigger" class="save-options-trigger" icon="chevron-down" :label="t('saveOptions')"
        :aria-expanded="open" :aria-controls="panelId" @click="open = ! open" />
      <div v-show="open" :id="panelId" class="save-options-panel">
        <p class="muted">{{ t('savePreferencesScope') }}</p>
        <label class="checkbox-label"><input v-model="commitOnSave" type="checkbox" :disabled="busy" /><span>{{ t('commitOnSave') }}</span></label>
        <label class="checkbox-label"><input v-model="customCommitMessage" type="checkbox" :disabled="busy" /><span>{{ t('customCommitMessage') }}</span></label>
        <button v-if="shouldCommit && ! commitOnly" type="button" :disabled="disabled" @click="close(true); emit('save', false)">{{ t('saveOnly') }}</button>
        <div v-if="pending?.length" class="pending-items">
          <p>{{ t('pendingChanges') }}</p>
          <ul>
            <li v-for="item in pending" :key="item.label">
              <span>{{ item.label }} <small v-if="item.shared">{{ t('sharedAsset') }}</small></span>
              <small v-if="item.staging">{{ t(item.staging.state === 'partial' ? 'partialFile' : 'stagedFile') }}</small>
              <small v-if="item.blocked">{{ t('unsupportedFile') }}</small>
              <PendingAsset v-else-if="item.asset" compact :path="item.asset" :disabled="busy || assetDisabled"
                @click="close(true); emit('asset', item.asset)" />
            </li>
          </ul>
        </div>
      </div>
    </template>
  </div>
  <CommitDialog v-if="confirming" :title="t(confirming === 'pending' ? 'commit' : 'saveAndCommit')" :custom="customCommitMessage" :choices="choices"
    @confirm="submit" @cancel="confirming = undefined" />
</template>

<style scoped>
.save-actions { position: relative; display: inline-flex; }
.save-actions.with-options > .primary { border-start-end-radius: 0; border-end-end-radius: 0; }
.save-options-trigger { border-start-start-radius: 0; border-end-start-radius: 0; border-inline-start-width: 0; color: var(--link); }
.save-options-trigger[aria-expanded="true"] { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--color-primary); }
.save-options-trigger[aria-expanded="true"] :deep(.icon-tip) { display: none; }
.stable-action { display: inline-grid; align-items: center; }
.stable-action > span { grid-area: 1 / 1; }
.stable-action .action-sizer { visibility: hidden; }
.save-options-panel {
  position: absolute; z-index: 2; inset-inline-end: 0; top: calc(100% + .25rem); background: var(--surface);
  border: 1px solid var(--border); border-radius: .3rem; padding: .75rem; box-shadow: 0 .3rem 1rem #0003;
  width: min(19rem, calc(100vw - 2rem));
}
.save-options-panel > button { margin-top: .4rem; }
.pending-items { margin-top: .5rem; padding-top: .5rem; border-top: 1px solid var(--border); font-size: .875rem; }
.pending-items ul { padding: 0; margin-top: .25rem; max-height: 30dvh; overflow: auto; }
.pending-items li { display: flex; justify-content: space-between; align-items: center; gap: .35rem; min-height: 1.75rem; overflow-wrap: anywhere; }
.pending-items small { color: var(--muted); flex: none; }
@media (max-width: 600px) {
  .save-actions.with-options { position: static; }
}
</style>
