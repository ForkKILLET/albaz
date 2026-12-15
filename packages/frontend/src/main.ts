import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'

import '#src/style.css'
import App from '#src/App.vue'
import { router } from '#src/router'
import zh from '#src/locales/zh.json'
import en from '#src/locales/en.json'
import { PostStore } from '#store/blog'
import { loadRuntimeConfig } from '#store/config'
import { Fetcher } from '#store/fetcher'
import { kPostStore } from '#util/injections'

const AVAILABLE_LANGS = ['zh', 'en']

const getStartupErrorMessage = (error: unknown): string => (
  error instanceof Error ? error.message : String(error)
)

const renderStartupError = (target: HTMLElement, error: unknown) => {
  target.className = 'startup-error'
  target.setAttribute('role', 'alert')
  target.textContent = `Failed to start Albaz: ${getStartupErrorMessage(error)}`
}

const main = async (target: HTMLElement) => {
  if (import.meta.env.DEV) document.title += ' [dev]'
  const config = await loadRuntimeConfig()
  const blogStore = new PostStore(new Fetcher(config.dataEndpoint), config.typst)
  const i18n = createI18n({
    messages: {
      zh,
      en,
    },
    locale: navigator.languages
      .find(lang => AVAILABLE_LANGS.some(availableLang => lang.startsWith(availableLang))) ?? 'en',
  })

  createApp(App)
    .use(router)
    .use(i18n)
    .provide(kPostStore, blogStore)
    .mount(target)
}

const target = document.querySelector<HTMLElement>('#app')
if (! target) {
  throw new Error('Missing Albaz mount target: #app')
}

void main(target).catch(error => {
  console.error(error)
  renderStartupError(target, error)
})
