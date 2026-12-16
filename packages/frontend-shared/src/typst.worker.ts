import { DEFAULT_TYPST_PACKAGE_ENDPOINT, ManifestRelativePath, TypstPackage } from '@albaz/schema'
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
import type { TypstProgress, TypstRequest, TypstResources } from './typst'

// Count the decoded bytes passing through to Wasm streaming compilation.
// Compressed Content-Length describes the wire size, not the decoded stream.
const trackDownload = (stage: 'engine' | 'renderer' | 'fonts', resources: TypstResources, update: () => void): typeof fetch => {
  let bytes = 0
  let last = 0
  return async (input, init) => {
    const response = await fetch(input, init)
    if (! response.ok) throw new Error(`Cannot load Typst asset: ${response.url} (${response.status})`)
    if (! response.body) return response
    const total = stage !== 'fonts' && ! response.headers.has('content-encoding')
      ? Number(response.headers.get('content-length')) || undefined : undefined
    const notify = () => {
      Object.assign(resources[stage], { bytes, total })
      update()
    }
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

  async preload(path: string): Promise<boolean> {
    if (this.authorization || path.startsWith('@memory/') || ! ManifestRelativePath.safeParse(path).success) return false
    const file = '/' + path
    if (this.mData.get(file)) return true
    this.removeFile(file)
    try {
      const response = await fetch(this.resolvePath(file))
      if (! response.ok) return false
      this.insertFile(file, new Uint8Array(await response.arrayBuffer()), new Date(0))
      return true
    }
    catch {
      // A prefetch miss is not a compilation error. Retry only if Typst reads it.
      return false
    }
  }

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
  private archives = new Map<string, Uint8Array>()
  private files: BlogFiles
  private endpoint: string
  constructor(files: BlogFiles, endpoint = DEFAULT_TYPST_PACKAGE_ENDPOINT) {
    super(files)
    this.files = files
    this.endpoint = endpoint
  }
  override resolvePath(spec: Parameters<FetchPackageRegistry['resolvePath']>[0]) {
    return new URL(`preview/${encodeURIComponent(spec.name)}-${encodeURIComponent(spec.version)}.tar.gz`, this.endpoint).href
  }
  async preload(spec: string): Promise<boolean> {
    if (! TypstPackage.safeParse(spec).success) return false
    const [name, version] = spec.slice('@preview/'.length).split(':')
    const url = this.resolvePath({ namespace: 'preview', name, version })
    if (this.cache.has(url) || this.archives.has(url)) return true
    try {
      // The list is a hint: a stale or unavailable package must not prevent compilation.
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (! response.ok) return false
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return false
      this.archives.set(url, bytes)
      return true
    }
    catch { return false }
  }
  override pullPackageData(spec: Parameters<FetchPackageRegistry['pullPackageData']>[0]) {
    const url = this.resolvePath(spec)
    const bytes = this.archives.get(url)
    if (bytes) {
      // The parent registry caches extracted files after resolving the import.
      this.archives.delete(url)
      return bytes
    }
    this.files.report?.({ stage: 'dependency', path: `@${spec.namespace}/${spec.name}:${spec.version}` })
    const data = super.pullPackageData(spec)
    this.files.report?.({ stage: 'compile' })
    return data
  }
}

let state: ReturnType<typeof open> | undefined
let queue = Promise.resolve()
const open = (key: string, files: BlogFiles, fonts: string[], resources: TypstResources, update: () => void, packageEndpoint?: string) => {
  const instance = new TypstSnippet()
  const engine = trackDownload('engine', resources, update)(compilerWasm)
  const renderer = trackDownload('renderer', resources, update)(rendererWasm)
  const fetchFont = trackDownload('fonts', resources, update)
  const { authorization } = files
  const downloadFont = async (url: string, token?: string) => {
    const response = await fetchFont(url, token ? { headers: { Authorization: token } } : undefined)
    return new Uint8Array(await response.arrayBuffer())
  }
  // Download immediately, then register in fallback order once the compiler is ready.
  const fontData: Uint8Array[] = []
  const fontsReady = Promise.all([
    ...[serif, bold, italic, math, mono].map(url => downloadFont(url)),
    ...fonts.map(path => downloadFont(files.resolvePath('/' + path), authorization)),
    downloadFont(cjk),
  ]).then(data => {
    fontData.push(...data)
    resources.fonts.ready = true
    update()
  })

  instance.setCompilerInitOptions({
    getModule: () => engine,
    beforeBuild: [
      async () => {
        resources.engine.ready = true
        update()
        await fontsReady
      },
      loadFonts(fontData, { assets: false }),
      async () => { fontData.length = 0 },
    ],
  })
  instance.setRendererInitOptions({ getModule: () => renderer })
  const registry = new BlogPackages(files, packageEndpoint)
  instance.use(TypstSnippet.withAccessModel(files), TypstSnippet.withPackageRegistry(registry))
  const compilerReady = Promise.all([instance.getCompiler(), engine, fontsReady]).then(([compiler]) => compiler)
  const rendererReady = Promise.all([instance.getRenderer(), renderer]).then(() => {
    resources.renderer.ready = true
    update()
  })
  return { instance, files, key, compilerReady, rendererReady, registry }
}

const preload = async (files: BlogFiles, dependencies: string[], resources: TypstResources, update: () => void) => {
  await Promise.all([files.main, ...dependencies].map(async path => {
    const loaded = await files.preload(path)
    if (path === files.main) {
      resources.content.ready = loaded
      resources.content.failed = ! loaded
    }
    else if (loaded) resources.dependencies.loaded++
    else resources.dependencies.failed++
    update()
  }))
}

self.onmessage = ({ data }: MessageEvent<TypstRequest & { id: number }>) => {
  const { id, endpoint, path, fonts = [], dependencies = [], draft, packageEndpoint, packages = [] } = data
  queue = queue.then(async () => {
    const authorization = draft?.authorization
    if (authorization && new URL(endpoint).origin !== self.location.origin) throw new Error('Expected a same-origin Typst preview endpoint')
    const key = JSON.stringify([endpoint, fonts, authorization, packageEndpoint])
    const cached = state?.key === key ? state : undefined
    const files = cached?.files ?? new BlogFiles(endpoint, { fullyCached: true })
    files.main = path
    files.authorization = authorization
    files.report = draft ? undefined : progress => self.postMessage({ id, progress })
    const resources: TypstResources = {
      engine: { ready: !! cached }, renderer: { ready: !! cached }, fonts: { ready: !! cached },
      content: { path, ready: false },
      dependencies: { loaded: 0, total: dependencies.length, failed: 0 },
      packages: { loaded: 0, total: packages.length, failed: 0 },
    }
    let preparing = true
    const update = () => {
      if (preparing) files.report?.({ stage: 'prepare', resources })
    }
    update()
    const session = cached ?? open(key, files, fonts, resources, update, packageEndpoint)
    const compile = async () => {
      const [compiler] = await Promise.all([
        session.compilerReady,
        draft ? undefined : preload(files, dependencies, resources, update),
        ...packages.map(async spec => {
          if (await session.registry.preload(spec)) resources.packages.loaded++
          else resources.packages.failed++
          update()
        }),
      ])
      preparing = false
      if (draft) {
        files.reads.clear()
        for (const file of files.mData.keys()) if (! file.startsWith('/@memory/')) files.removeFile(file)
        await compiler.reset()
        compiler.resetShadow()
        compiler.addSource('/' + path, draft.text)
      }
      files.report?.({ stage: 'compile' })
      const result = await compiler.compile({ mainFilePath: '/' + path, root: '/', diagnostics: 'unix' })
      if (! resources.renderer.ready) {
        preparing = true
        update()
      }
      return result
    }
    // Rendering needs both results, but compiling never has to wait for the renderer.
    const [result] = await Promise.all([compile(), session.rendererReady])
    state = session
    const reads = [...files.reads].map(([path, available]) => ({ path, available }))
    if (! result.result) {
      self.postMessage({ id, error: result.diagnostics?.join('\n') || 'Typst compilation failed', reads })
      return
    }
    files.report?.({ stage: 'render' })
    const svg = await session.instance.svg({ vectorData: result.result, data_selection: { body: true, defs: true, css: true, js: false } })
    self.postMessage({ id, svg, reads })
  }).catch((error: unknown) => self.postMessage({ id, error: error instanceof Error ? error.message : String(error), reads: [] }))
}
