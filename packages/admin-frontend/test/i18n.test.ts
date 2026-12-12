import { describe, expect, it } from 'vitest'
import { createAdminI18n, resolveLocale } from '../src/i18n'
import en from '../src/locales/en.json'
import zh from '../src/locales/zh.json'

describe('admin locale', () => {
  it('prefers a saved choice, then the first supported browser language', () => {
    expect(resolveLocale('en', ['zh-CN'])).toBe('en')
    expect(resolveLocale('invalid', ['ja', 'zh-Hant-TW', 'en-US'])).toBe('zh')
    expect(resolveLocale(null, ['EN-GB', 'zh'])).toBe('en')
    expect(resolveLocale(null, ['ja'])).toBe('en')
  })

  it('covers the same messages and formats counts in both languages', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    const { global } = createAdminI18n('en')
    expect(global.t('postCount', 1)).toBe('1 post')
    expect(global.t('postCount', 2)).toBe('2 posts')
    global.locale.value = 'zh'
    expect(global.t('postCount', 2)).toBe('2 篇文章')
  })
})
