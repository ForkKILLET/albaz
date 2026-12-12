<script setup lang="ts">
import { onUnmounted, ref, useTemplateRef, watch } from 'vue'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ text: string, mediaType: ManifestMediaType, label?: string }>()
const { t, message } = useAdminI18n()
const emit = defineEmits<{ scroll: [element: Element], ready: [] }>()
const frame = useTemplateRef('frame')
const html = ref('')
const error = ref<UiMessage>()
let scrollListener: AbortController | undefined

// Same-origin access is for measuring and scrolling the document only. The
// sandbox still disables scripts, form submission and top-level navigation.
const getScroller = () => frame.value?.contentDocument?.scrollingElement

const observeScroll = () => {
  scrollListener?.abort()
  const document = frame.value?.contentDocument
  const scroller = document?.scrollingElement
  if (! document || ! scroller) return
  scrollListener = new AbortController()
  document.addEventListener('scroll', () => emit('scroll', scroller), { passive: true, signal: scrollListener.signal })
  emit('ready')
}

defineExpose({ getScroller })
onUnmounted(() => scrollListener?.abort())

const previewDocument = (body: string) => `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<style>
:root{color-scheme:light dark;font-family:system-ui,Avenir,Helvetica,Arial,sans-serif;line-height:1.5;overflow-wrap:anywhere;color:#ffffffde;background:#242424}
@media(prefers-color-scheme:light){:root{color:#213547;background:#fff}}
body{padding:1rem;margin:0}a{color:#646cff}img{max-width:100%}pre{white-space:pre-wrap}code{font-family:monospace}table{max-width:100%}
</style></head><body>${body}</body></html>`

watch(() => [props.text, props.mediaType] as const, async ([text, mediaType], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  error.value = undefined
  try {
    // Keep the preview self-contained. Local asset serving is a separate feature.
    const body = mediaType === 'text/html' ? text : await (await import('@albaz/frontend-shared')).renderMarkdown(text, (href, kind) => kind === 'image' && href.startsWith('data:image/') ? href : href.startsWith('#') ? href : '#')
    if (current) html.value = previewDocument(body)
  }
  catch (cause) { if (current) error.value = message('previewFailed', {}, cause instanceof Error ? cause.message : String(cause)) }
}, { immediate: true })
</script>

<template>
  <p v-if="error" class="preview-message error" role="alert">{{ error() }}</p>
  <iframe v-else-if="html" ref="frame" :title="label ?? t('articlePreview')" sandbox="allow-same-origin" referrerpolicy="no-referrer" :srcdoc="html" @load="observeScroll"></iframe>
  <p v-else class="preview-message" role="status">{{ t('rendering') }}</p>
</template>

<style scoped>
iframe, .preview-message { display: block; width: 100%; height: var(--pane-height); border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.preview-message { padding: 1rem; }
</style>
