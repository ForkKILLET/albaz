<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ManifestMediaType } from '@albaz/schema'

const props = defineProps<{ text: string, mediaType: ManifestMediaType }>()
const html = ref('')
const error = ref('')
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
  error.value = ''
  try {
    // Keep the preview self-contained. Local asset serving is a separate feature.
    const body = mediaType === 'text/html' ? text : await (await import('@albaz/frontend-shared')).renderMarkdown(text, (href, kind) => kind === 'image' && href.startsWith('data:image/') ? href : href.startsWith('#') ? href : '#')
    if (current) html.value = previewDocument(body)
  }
  catch (cause) { if (current) error.value = cause instanceof Error ? cause.message : String(cause) }
}, { immediate: true })
</script>

<template>
  <div class="preview-pane">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <iframe v-else-if="html" title="Article preview" sandbox="" referrerpolicy="no-referrer" :srcdoc="html"></iframe>
    <p v-else role="status">Rendering preview…</p>
    <p class="muted preview-note">Isolated preview · images and other external resources are not loaded.</p>
  </div>
</template>

<style scoped>
.preview-pane { min-width: 0; display: flex; flex-direction: column; }
iframe { width: 100%; height: 100%; min-height: 28rem; border: 1px solid var(--border); border-radius: .3rem; background: var(--input); }
.preview-note { font-size: .75rem; margin-top: .45rem; }
</style>
