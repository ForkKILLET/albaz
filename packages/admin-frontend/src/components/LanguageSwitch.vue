<script setup lang="ts">
import { computed } from 'vue'
import AppSelect from './AppSelect.vue'
import { languages, localeKey, resolveLocale, useAdminI18n } from '../i18n'
import type { Locale } from '../i18n'

const { locale, t } = useAdminI18n()
const options = languages.map(language => ({ ...language, lang: language.value }))
const selected = computed<Locale>({
  get: () => resolveLocale(locale.value, []),
  set: value => {
    locale.value = value
    localStorage.setItem(localeKey, value)
  },
})
</script>

<template>
  <AppSelect v-model="selected" class="language-select" :label="t('language')" :options="options" hide-label />
</template>

<style scoped>
.language-select { inline-size: 6.5rem; }
.language-select :deep(.select-popup) { z-index: 4; }
</style>
