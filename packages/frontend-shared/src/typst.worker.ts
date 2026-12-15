import { ManifestRelativePath } from '@albaz/schema'
import { TypstSnippet } from '@myriaddreamin/typst.ts/contrib/snippet'
import { FetchAccessModel } from '@myriaddreamin/typst.ts/fs/fetch'
import { FetchPackageRegistry } from '@myriaddreamin/typst.ts/fs/package'
import { loadFonts } from '@myriaddreamin/typst.ts/options.init'
import compilerWasm from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url'
import rendererWasm from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url'
import serif from '@typst-wasm/fonts/LibertinusSerif-Regular.otf?url'
import bold from '@typst-wasm/fonts/LibertinusSerif-Bold.otf?url'
import italic from '@typst-wasm/fonts/LibertinusSerif-Italic.otf?url'
import math from '@typst-wasm/fonts/NewCMMath-Regular.otf?url'
import mono from '@typst-wasm/fonts/DejaVuSansMono.ttf?url'
import cjk from '@fontpkg/noto-sans-cjk-sc/NotoSansCJKsc-Regular.otf?url'
import type { TypstDraft, TypstProgress } from './typst'

// Count the decoded bytes passing through to Wasm streaming compilation.
// Compressed Content-Length describes the wire size, not the decoded stream.
const trackDownload = (stage: 'engine' | 'renderer' | 'fonts', report: (progress: TypstProgress) => void): typeof fetch => {
  let bytes = 0
  let last = 0
  return async (input, init) => {
    const response = await fetch(input, init)
    if (! response.ok) throw new Error(`Cannot load Typst asset: ${response.url} (${response.status})`)
    if (! response.body) return response
    const total = stage !== 'fonts' && ! response.headers.has('content-encoding')
      ? Number(response.headers.get('content-length')) || undefined : undefined
    const notify = () => report({ stage, bytes, total })
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.length
        if (performance.now() - last > 80) {
          notify()
          last = performance.now()
        }
        controller.enqueue(chunk)
      },
      flush: notify,
    }))
    return new Response(body, { headers: response.headers })
  }
}

// Typst's filesystem API is synchronous; all asset reads stay inside this worker.
class BlogFiles extends FetchAccessModel {
  authorization?: string
  main = ''
  report?: (progress: TypstProgress) => void
  reads = new Map<string, boolean>()

  override resolvePath(file: string): string {
    if (this.authorization) return super.resolvePath('?path=' + encodeURIComponent(file.slice(1)))
    return super.resolvePath(file.split('/').map(encodeURIComponent).join('/'))
  }
  override getMTime(file: string): Date | undefined {
    return file.startsWith('/@memory/') ? super.getMTime(file) : new Date(0)
  }
  override readAll(file: string): Uint8Array | undefined {
    if (file.startsWith('/@memory/')) return super.readAll(file)
    const path = file.slice(1)
    if (! ManifestRelativePath.safeParse(path).success) return
    const bytes = super.readAll(file)
    if (this.authorization) this.reads.set(path, bytes !== undefined)
    return bytes
  }
  override readAllInternal(file: string): Uint8Array | undefined {
    if (! this.authorization) {
      const path = file.slice(1)
      this.report?.({ stage: path === this.main ? 'content' : 'dependency', path })
      const data = super.readAllInternal(file)
      this.report?.({ stage: 'compile' })
      return data
    }
    const request = new XMLHttpRequest()
    request.open('GET', this.resolvePath(file), false)
    request.setRequestHeader('Authorization', this.authorization)
    request.overrideMimeType('text/plain; charset=x-user-defined')
    request.send()
    if (request.status === 200) return Uint8Array.from(request.responseText, char => char.charCodeAt(0) & 0xff)
  }
}

class BlogPackages extends FetchPackageRegistry {
  private files: BlogFiles
  constructor(files: BlogFiles) {
    super(files)
    this.files = files
  }
  override pullPackageData(spec: Parameters<FetchPackageRegistry['pullPackageData']>[0]) {
    this.files.report?.({ stage: 'dependency', path: `@${spec.namespace}/${spec.name}:${spec.version}` })
    const data = super.pullPackageData(spec)
    this.files.report?.({ stage: 'compile' })
    return data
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
  const report = (progress: TypstProgress) => files.report?.(progress)
  instance.setCompilerInitOptions({
    getModule: () => authorization ? compilerWasm : trackDownload('engine', report)(compilerWasm),
    beforeBuild: [
      async () => report({ stage: 'fonts' }),
      loadFonts([serif, bold, italic, math, mono, ...extraFonts, cjk], {
        assets: false, fetcher: authorization ? undefined : trackDownload('fonts', report),
      }),
    ],
  })
  instance.setRendererInitOptions({
    getModule: () => authorization ? rendererWasm : trackDownload('renderer', report)(rendererWasm),
  })
  instance.use(TypstSnippet.withAccessModel(files), TypstSnippet.withPackageRegistry(new BlogPackages(files)))
  return { instance, files, key: JSON.stringify([endpoint, fonts, authorization]) }
}

self.onmessage = ({ data }: MessageEvent<{ id: number, endpoint: string, path: string, fonts?: string[], draft?: TypstDraft }>) => {
  const { id, endpoint, path, fonts = [], draft } = data
  queue = queue.then(async () => {
    const authorization = draft?.authorization
    if (authorization && new URL(endpoint).origin !== self.location.origin) throw new Error('Expected a same-origin Typst preview endpoint')
    const report = (progress: TypstProgress) => self.postMessage({ id, progress })
    if (state?.key !== JSON.stringify([endpoint, fonts, authorization])) {
      if (! draft) report({ stage: 'engine' })
      state = await open(endpoint, fonts, authorization)
    }
    const { instance, files } = state
    files.main = path
    files.report = draft ? undefined : report
    const compiler = await instance.getCompiler()
    if (draft) {
      files.reads.clear()
      for (const file of files.mData.keys()) if (! file.startsWith('/@memory/')) files.removeFile(file)
      await compiler.reset()
      compiler.resetShadow()
      compiler.addSource('/' + path, draft.text)
    }
    files.report?.({ stage: 'compile' })
    const result = await compiler.compile({ mainFilePath: '/' + path, root: '/', diagnostics: 'unix' })
    const reads = [...files.reads].map(([path, available]) => ({ path, available }))
    if (! result.result) {
      self.postMessage({ id, error: result.diagnostics?.join('\n') || 'Typst compilation failed', reads })
      return
    }
    files.report?.({ stage: 'renderer' })
    await instance.getRenderer()
    files.report?.({ stage: 'render' })
    const svg = await instance.svg({ vectorData: result.result, data_selection: { body: true, defs: true, css: true, js: false } })
    self.postMessage({ id, svg, reads })
  }).catch((error: unknown) => self.postMessage({ id, error: error instanceof Error ? error.message : String(error), reads: [] }))
}
