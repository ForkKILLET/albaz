<script setup lang="ts">
import { computed, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { ContentDependency, ManifestRelativePath, resolveContentLink } from '@albaz/schema'
import type { ManifestMediaType } from '@albaz/schema'
import { useAdmin } from '../context'
import { useAdminI18n, type UiMessage } from '../i18n'

const props = defineProps<{ text: string, mediaType: ManifestMediaType, label?: string, contentPath?: string,
  typstRenderer?: 'html' | 'svg', dependencies?: ContentDependency[], typstPackages?: string[], canAddDependencies?: boolean, zoom?: number }>()
const { client, capabilities } = useAdmin()
const { t, message } = useAdminI18n()
const emit = defineEmits<{ scroll: [element: Element], ready: [], addDependency: [path: string] }>()
const frame = useTemplateRef('frame')
const html = ref('')
const error = ref<UiMessage>()
const accessDenied = ref(false)
const resources = ref<{ path: string, available: boolean }[]>([])
const notices = computed(() => {
  const declared = new Set(props.dependencies?.map(entry => entry.path))
  return resources.value.flatMap(entry => {
    const unlisted = props.canAddDependencies && ! declared.has(entry.path)
      && entry.path !== props.contentPath && ContentDependency.shape.path.safeParse(entry.path).success
    return unlisted || ! entry.available ? [{ ...entry, unlisted }] : []
  })
})
let scrollListener: AbortController | undefined
const imageUrls = new Map<string, string>()

// Same-origin access is for measuring and scrolling the document only. The
// sandbox still disables scripts, form submission and top-level navigation.
const getScroller = () => frame.value?.contentDocument?.scrollingElement
const applyZoom = () => frame.value?.contentDocument?.documentElement.style.setProperty('--preview-zoom', String(props.zoom ?? 1))
watch(() => props.zoom, applyZoom)

const observeScroll = () => {
  scrollListener?.abort()
  const document = frame.value?.contentDocument
  const scroller = document?.scrollingElement
  if (! document || ! scroller) return
  applyZoom()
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
body{padding:1rem;margin:0;zoom:var(--preview-zoom,1)}a{color:#646cff}img{max-width:100%}svg.typst-doc{display:block;height:auto}pre{white-space:pre-wrap}code{font-family:monospace}table{max-width:100%}
svg.typst-doc .typst-text:is([fill="#000"],[fill="#000000"]){fill:currentColor}
</style></head><body>${body}</body></html>`

watch(() => [props.text, props.mediaType, props.contentPath, props.typstRenderer] as const, async ([text, mediaType, contentPath, renderer], _, onCleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  let timeout: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => { clearTimeout(timeout); controller.abort() })
  error.value = undefined
  accessDenied.value = false
  resources.value = []
  const files = new Map<string, boolean>()
  try {
    if (mediaType === 'text/typst') {
      const draftPath = ManifestRelativePath.parse(contentPath || 'draft.typ')
      await new Promise<void>(resolve => { timeout = setTimeout(resolve, 300); signal.addEventListener('abort', () => resolve(), { once: true }) })
      if (signal.aborted) return
      if (renderer === 'svg') {
        const result = await client.previewTypstSvg(draftPath, text, capabilities.value?.typstFonts, capabilities.value?.typstPackageEndpoint, props.typstPackages)
        if (signal.aborted) return
        resources.value = result.reads
        if (result.svg === undefined) throw new Error(result.error ?? 'Typst compilation failed')
        const document = new DOMParser().parseFromString(result.svg, 'text/html')
        const svg = document.querySelector<SVGSVGElement>('svg.typst-doc')
        // SVG coordinates use Typst points. Match default 11pt text to 1rem like the HTML preview,
        // and keep the page scale in split view instead of shrinking it to fit.
        if (svg) svg.style.width = `${svg.viewBox.baseVal.width / 11}rem`
        html.value = previewDocument(document.body.innerHTML)
        return
      }
      const { html: rendered, dependencies } = await client.previewTypst(draftPath, text, signal)
      if (signal.aborted) return
      resources.value = dependencies.map(path => ({ path, available: true }))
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
      if (cached) { files.set(path, true); return cached }
      let pending = reads.get(path)
      if (! pending) {
        pending = client.previewImage(path, signal).then(blob => {
          files.set(path, !! blob)
          if (! blob || signal.aborted) return
          const url = URL.createObjectURL(blob)
          imageUrls.set(path, url)
          return url
        }).catch(() => { files.set(path, false); return undefined })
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
    resources.value = [...files].map(([path, available]) => ({ path, available }))
    for (const [path, url] of imageUrls) if (! activePaths.has(path)) {
      URL.revokeObjectURL(url)
      imageUrls.delete(path)
    }
    html.value = previewDocument(template.innerHTML)
  }
  catch (cause) {
    if (signal.aborted) return
    const detail = cause instanceof Error ? cause.message : String(cause)
    if (mediaType === 'text/typst') {
      const missing = detail.match(/file not found \(searched at [^\r\n]*?[/\\]albaz-typst-[^/\\]+[/\\]([^\r\n]+)\)/)
      if (! resources.value.length && missing?.[1]) {
        const relative = missing[1].replaceAll('\\', '/')
        if (ContentDependency.shape.path.safeParse(relative).success) resources.value = [{ path: relative, available: false }]
      }
      accessDenied.value = /access denied|outside of project root/i.test(detail)
    }
    error.value = message('previewFailed', {}, detail)
  }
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
  <div class="preview-pane">
    <ul v-if="notices.length" class="resource-notices" :aria-label="t('previewResources')">
      <li v-for="entry in notices" :key="entry.path" class="actions">
        <code>{{ entry.path }}</code>
        <span :class="entry.available ? 'muted' : 'error'">{{ t(entry.available ? 'previewUndeclared' : 'previewResourceMissing') }}</span>
        <button v-if="entry.unlisted" type="button" :aria-label="t('addDependencyPath', { path: entry.path })"
          @click="emit('addDependency', entry.path)">{{ t('addDependency') }}</button>
      </li>
    </ul>
    <p v-if="error" class="preview-message error" role="alert">{{ error() }}<template v-if="accessDenied">{{ '\n' + t('typstPreviewAccessHint') }}</template></p>
    <iframe v-else-if="html" ref="frame" :title="label ?? t('articlePreview')" sandbox="allow-same-origin" referrerpolicy="no-referrer" :srcdoc="html" @load="observeScroll"></iframe>
    <p v-else class="preview-message" role="status">{{ t('rendering') }}</p>
  </div>
</template>

<style scoped>
.preview-pane { display: flex; flex-direction: column; width: 100%; height: var(--pane-height); min-height: 0; min-width: 0; }
iframe, .preview-message { display: block; width: 100%; flex: 1 1 0; min-height: 0; border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.preview-message { padding: 1rem; }
.preview-message.error { white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; }
.resource-notices { display: grid; flex: none; gap: .2rem; max-height: min(30%, 9rem); overflow: auto; list-style: none; padding: .3rem .45rem; font-size: .85rem; border: 1px solid var(--border); border-radius: .3rem; margin-bottom: .3rem; }
.resource-notices code { overflow-wrap: anywhere; min-width: 0; }
.resource-notices button { min-height: 1.65rem; padding: .15rem .4rem; }
</style>
