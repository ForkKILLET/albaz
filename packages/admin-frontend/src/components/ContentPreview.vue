<script setup lang="ts">
import { onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { ManifestRelativePath, resolveContentLink } from '@albaz/schema'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ text: string, mediaType: ManifestMediaType, label?: string, contentPath?: string, typstRenderer?: 'html' | 'svg' }>()
const { client, capabilities } = useAdmin()
const { t, message } = useAdminI18n()
const emit = defineEmits<{ scroll: [element: Element], ready: [] }>()
const frame = useTemplateRef('frame')
const html = ref('')
const error = ref<UiMessage>()
let scrollListener: AbortController | undefined
const imageUrls = new Map<string, string>()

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
onUnmounted(() => {
  scrollListener?.abort()
  for (const url of imageUrls.values()) URL.revokeObjectURL(url)
  imageUrls.clear()
})

const previewDocument = (body: string) => `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<style>
:root{color-scheme:light dark;font-family:system-ui,Avenir,Helvetica,Arial,sans-serif;line-height:1.5;overflow-wrap:anywhere;color:#ffffffde;background:#242424}
@media(prefers-color-scheme:light){:root{color:#213547;background:#fff}}
body{padding:1rem;margin:0}a{color:#646cff}img,svg.typst-doc{max-width:100%}svg.typst-doc{height:auto}pre{white-space:pre-wrap}code{font-family:monospace}table{max-width:100%}
</style></head><body>${body}</body></html>`

watch(() => [props.text, props.mediaType, props.contentPath, props.typstRenderer] as const, async ([text, mediaType, contentPath, renderer], _, onCleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  let timeout: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => { clearTimeout(timeout); controller.abort() })
  error.value = undefined
  try {
    if (mediaType === 'text/typst') {
      const draftPath = ManifestRelativePath.parse(contentPath || 'draft.typ')
      await new Promise<void>(resolve => { timeout = setTimeout(resolve, 300); signal.addEventListener('abort', () => resolve(), { once: true }) })
      if (signal.aborted) return
      if (renderer === 'svg') {
        const svg = await client.previewTypstSvg(draftPath, text, capabilities.value?.typstFonts)
        if (! signal.aborted) html.value = previewDocument(svg)
        return
      }
      const { html: rendered } = await client.previewTypst(draftPath, text, signal)
      if (signal.aborted) return
      const document = new DOMParser().parseFromString(rendered, 'text/html')
      html.value = previewDocument([...document.head.querySelectorAll('style')].map(style => style.outerHTML).join('') + document.body.innerHTML)
      return
    }
    const body = mediaType === 'text/html' ? text : await (await import('@albaz/frontend-shared')).renderMarkdown(text, (href, kind) => kind === 'image' || href.startsWith('#') ? href : '#')
    if (signal.aborted) return
    const template = document.createElement('template')
    template.innerHTML = body
    const base = ManifestRelativePath.safeParse(contentPath)
    const reads = new Map<string, Promise<string | undefined>>()
    const activePaths = new Set<string>()
    const sourceFor = (image: HTMLImageElement) => {
      const href = image.getAttribute('src')?.trim() ?? ''
      if (href.startsWith('data:image/')) return href
      if (! base.success) return
      const resolved = resolveContentLink(href, base.data, new Map())
      if (resolved.kind !== 'relative') return
      const path = resolved.contentPath
      activePaths.add(path)
      const cached = imageUrls.get(path)
      if (cached) return cached
      let pending = reads.get(path)
      if (! pending) {
        pending = client.previewImage(path, signal).then(blob => {
          if (! blob || signal.aborted) return
          const url = URL.createObjectURL(blob)
          imageUrls.set(path, url)
          return url
        }).catch(() => undefined) // A missing or unreadable image shouldn't hide the article.
        reads.set(path, pending)
      }
      return pending
    }
    const pending = [...template.content.querySelectorAll('img')].flatMap(image => {
      const source = sourceFor(image)
      if (source instanceof Promise) return [source.then(url => setImage(image, url))]
      setImage(image, source)
      return []
    })
    if (pending.length) await Promise.all(pending)
    if (signal.aborted) return
    for (const [path, url] of imageUrls) if (! activePaths.has(path)) {
      URL.revokeObjectURL(url)
      imageUrls.delete(path)
    }
    html.value = previewDocument(template.innerHTML)
  }
  catch (cause) { if (! signal.aborted) error.value = message('previewFailed', {}, cause instanceof Error ? cause.message : String(cause)) }
}, { immediate: true })

function setImage(image: HTMLImageElement, url?: string) {
  if (url) image.setAttribute('src', url)
  else image.removeAttribute('src')
  // A responsive source must not override the authenticated preview image.
  image.removeAttribute('srcset')
  image.closest('picture')?.querySelectorAll('source[srcset]').forEach(source => source.removeAttribute('srcset'))
}
</script>

<template>
  <p v-if="error" class="preview-message error" role="alert">{{ error() }}</p>
  <iframe v-else-if="html" ref="frame" :title="label ?? t('articlePreview')" sandbox="allow-same-origin" referrerpolicy="no-referrer" :srcdoc="html" @load="observeScroll"></iframe>
  <p v-else class="preview-message" role="status">{{ t('rendering') }}</p>
</template>

<style scoped>
iframe, .preview-message { display: block; width: 100%; height: var(--pane-height); border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.preview-message { padding: 1rem; }
.preview-message.error { white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; }
</style>
