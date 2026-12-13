import { ManifestRelativePath } from '@albaz/schema'
import { TypstSnippet } from '@myriaddreamin/typst.ts/contrib/snippet'
import { FetchAccessModel } from '@myriaddreamin/typst.ts/fs/fetch'
import compilerWasm from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url'
import rendererWasm from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url'
import serif from '@typst-wasm/fonts/LibertinusSerif-Regular.otf?url'
import bold from '@typst-wasm/fonts/LibertinusSerif-Bold.otf?url'
import italic from '@typst-wasm/fonts/LibertinusSerif-Italic.otf?url'
import math from '@typst-wasm/fonts/NewCMMath-Regular.otf?url'
import mono from '@typst-wasm/fonts/DejaVuSansMono.ttf?url'
import type { TypstDraft } from './typst'

// Typst's filesystem API is synchronous; all asset reads stay inside this worker.
class BlogFiles extends FetchAccessModel {
  authorization?: string

  override resolvePath(file: string): string {
    if (this.authorization) return super.resolvePath('?path=' + encodeURIComponent(file.slice(1)))
    return super.resolvePath(file.split('/').map(encodeURIComponent).join('/'))
  }
  override getMTime(file: string): Date | undefined {
    return file.startsWith('/@memory/') ? super.getMTime(file) : new Date(0)
  }
  override readAll(file: string): Uint8Array | undefined {
    if (! file.startsWith('/@memory/') && ! ManifestRelativePath.safeParse(file.slice(1)).success) return
    return super.readAll(file)
  }
  override readAllInternal(file: string): Uint8Array | undefined {
    if (! this.authorization) return super.readAllInternal(file)
    const request = new XMLHttpRequest()
    request.open('GET', this.resolvePath(file), false)
    request.setRequestHeader('Authorization', this.authorization)
    request.overrideMimeType('text/plain; charset=x-user-defined')
    request.send()
    if (request.status === 200) return Uint8Array.from(request.responseText, char => char.charCodeAt(0) & 0xff)
  }
}

let state: Awaited<ReturnType<typeof open>> | undefined
let queue = Promise.resolve()
const open = async (endpoint: string, fonts: string[], authorization?: string) => {
  const instance = new TypstSnippet()
  const files = new BlogFiles(endpoint, { fullyCached: true })
  files.authorization = authorization
  const extraFonts = authorization ? await Promise.all(fonts.map(async path => {
    const response = await fetch(files.resolvePath('/' + path), { headers: { Authorization: authorization } })
    if (! response.ok) throw new Error(`Cannot load Typst font: ${path}`)
    return new Uint8Array(await response.arrayBuffer())
  })) : fonts.map(file => files.resolvePath('/' + file))
  instance.setCompilerInitOptions({ getModule: () => compilerWasm })
  instance.setRendererInitOptions({ getModule: () => rendererWasm })
  instance.use(TypstSnippet.withAccessModel(files), TypstSnippet.fetchPackageRegistry(files),
    TypstSnippet.disableDefaultFontAssets(), TypstSnippet.preloadFonts([
      serif, bold, italic, math, mono, ...extraFonts,
    ]))
  return { instance, files, key: JSON.stringify([endpoint, fonts, authorization]) }
}

self.onmessage = ({ data }: MessageEvent<{ id: number, endpoint: string, path: string, fonts?: string[], draft?: TypstDraft }>) => {
  const { id, endpoint, path, fonts = [], draft } = data
  queue = queue.then(async () => {
    const authorization = draft?.authorization
    if (authorization && new URL(endpoint).origin !== self.location.origin) throw new Error('Expected a same-origin Typst preview endpoint')
    if (state?.key !== JSON.stringify([endpoint, fonts, authorization])) state = await open(endpoint, fonts, authorization)
    const { instance, files } = state
    const compiler = await instance.getCompiler()
    if (draft) {
      for (const file of files.mData.keys()) if (! file.startsWith('/@memory/')) files.removeFile(file)
      await compiler.reset()
      compiler.resetShadow()
      compiler.addSource('/' + path, draft.text)
    }
    const result = await compiler.compile({ mainFilePath: '/' + path, root: '/', diagnostics: 'unix' })
    if (! result.result) throw new Error(result.diagnostics?.join('\n') || 'Typst compilation failed')
    const svg = await instance.svg({ vectorData: result.result, data_selection: { body: true, defs: true, css: true, js: false } })
    self.postMessage({ id, svg })
  }).catch((error: unknown) => self.postMessage({ id, error: error instanceof Error ? error.message : String(error) }))
}
