import { createI18n, useI18n } from 'vue-i18n'
import en from './locales/en.json'
import zhCatalog from './locales/zh.json'
import { ApiError, errorMessage } from './api'

type MessageKey = keyof typeof en
const zh: typeof en = zhCatalog
export const languages = [{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }] as const
export type Locale = typeof languages[number]['value']
export const localeKey = 'albaz.admin.locale'

export const resolveLocale = (saved: string | null, preferred: readonly string[]): Locale => {
  if (saved === 'zh' || saved === 'en') return saved
  for (const language of preferred) {
    const primary = language.toLowerCase().split('-')[0]
    if (primary === 'zh' || primary === 'en') return primary
  }
  return 'en'
}

const date = { year: 'numeric', month: 'numeric', day: 'numeric' } as const
const datetime = { ...date, hour: 'numeric', minute: '2-digit', second: '2-digit' } as const
const datetimeFormats = { en: { date, datetime }, zh: { date, datetime } }

export const createAdminI18n = (locale: Locale) => createI18n({
  legacy: false,
  locale,
  fallbackLocale: 'en',
  messages: { en, zh },
  datetimeFormats,
})

// Keep feedback as a message so an already displayed notice follows language switches.
export type UiMessage = () => string

export const useAdminI18n = () => {
  const { t, d, n, locale } = useI18n({ useScope: 'global' })
  const message = (key: MessageKey, params: Record<string, string> = {}, detail?: string): UiMessage =>
    () => detail ? t(key, params) + '\n' + detail : t(key, params)
  const describeError = (cause: unknown): UiMessage => {
    if (cause instanceof ApiError) {
      switch (cause.code) {
        case 'unauthorized': return message('invalidSession')
        case 'post_not_found': return message('postNotFound')
        case 'manifest_invalid': return message('manifestInvalid', {}, errorMessage(cause))
        case 'content_already_exists': return message('contentExists', {}, errorMessage(cause))
      }
    }
    return message('operationFailed', {}, errorMessage(cause))
  }
  return { t, d, n, locale, message, describeError }
}
