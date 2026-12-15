<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import type { IgnoreRulePreview } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'
import FilePicker from './FilePicker.vue'
import IconButton from './IconButton.vue'

const props = defineProps<{ path: string, text: string }>()
const { client } = useAdmin()
const { t, n, locale, describeError } = useAdminI18n()
const groups = ['ignored', 'included', 'tracked'] as const
const group = ref<keyof IgnoreRulePreview>('ignored')
const result = shallowRef<IgnoreRulePreview>()
const error = shallowRef<UiMessage>()
const load = async () => {
  result.value = error.value = undefined
  try {
    const preview = await client.previewIgnoreRules(props.path, props.text)
    result.value = preview
    if (! preview[group.value].length) group.value = groups.find(key => preview[key].length) ?? 'ignored'
  }
  catch (cause) { error.value = describeError(cause) }
}
onMounted(load)
</script>

<template>
  <div v-if="error" class="actions"><span role="alert" class="error">{{ error() }}</span><button @click="load">{{ t('retry') }}</button></div>
  <p v-else-if="! result" class="muted" role="status">{{ t('loading') }}</p>
  <template v-else>
    <div class="actions">
      <div class="button-group view-switch" role="group" :aria-label="t('ignoreRules')">
        <button v-for="key in groups" :key="key" :aria-pressed="key === group" @click="group = key">
          {{ t(`${key}Rules`) }} <span class="count-badge">{{ n(result[key].length) }}</span>
        </button>
      </div>
      <IconButton icon="sync" :label="t('refresh')" @click="load" />
    </div>
    <p v-if="group === 'tracked'" class="muted">{{ t('trackedRuleHint') }}</p>
    <p v-if="! result[group].length" class="muted">{{ t('emptyRuleGroup') }}</p>
    <FilePicker v-else :key="group" :paths="result[group]" :locale="locale" :label="t(`${group}Rules`)" :search-label="t('searchFiles')"
      :search-scope-label="t('searchEntireDataDirectory')" :location-label="t('importDirectoryLocation')"
      :root-label="t('importDataDirectory')" :expand-label="name => t('expandImportDirectory', { name })"
      :collapse-label="name => t('collapseImportDirectory', { name })">
      <template #empty><p class="muted">{{ t('emptyRuleGroup') }}</p></template>
    </FilePicker>
  </template>
</template>
