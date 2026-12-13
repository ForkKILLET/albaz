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

// Typst's filesystem API is synchronous; all asset reads stay inside this worker.
class BlogFiles extends FetchAccessModel {
  override resolvePath(file: string): string {
    return super.resolvePath(file.split('/').map(encodeURIComponent).join('/'))
  }
  override getMTime(file: string): Date | undefined {
    return file.startsWith('/@memory/') ? super.getMTime(file) : new Date(0)
  }
  override readAll(file: string): Uint8Array | undefined {
    if (! file.startsWith('/@memory/') && ! ManifestRelativePath.safeParse(file.slice(1)).success) return
    return super.readAll(file)
  }
}

let compiler: TypstSnippet | undefined
let queue = Promise.resolve()
const open = (endpoint: string, fonts: string[] = []) => {
  const instance = new TypstSnippet()
  const files = new BlogFiles(endpoint, { fullyCached: true })
  instance.setCompilerInitOptions({ getModule: () => compilerWasm })
  instance.setRendererInitOptions({ getModule: () => rendererWasm })
  instance.use(TypstSnippet.withAccessModel(files), TypstSnippet.fetchPackageRegistry(files),
    TypstSnippet.disableDefaultFontAssets(), TypstSnippet.preloadFonts([
      serif, bold, italic, math, mono, ...fonts.map(file => files.resolvePath('/' + file)),
    ]))
  return instance
}

self.onmessage = ({ data }: MessageEvent<{ id: number, endpoint: string, path: string, fonts?: string[] }>) => {
  const { id, endpoint, path, fonts } = data
  queue = queue.then(async () => {
    const instance = compiler ??= open(endpoint, fonts)
    const result = await (await instance.getCompiler()).compile({ mainFilePath: '/' + path, root: '/', diagnostics: 'unix' })
    if (! result.result) throw new Error(result.diagnostics?.join('\n') || 'Typst compilation failed')
    const svg = await instance.svg({ vectorData: result.result, data_selection: { body: true, defs: true, css: true, js: false } })
    self.postMessage({ id, svg })
  }).catch((error: unknown) => self.postMessage({ id, error: error instanceof Error ? error.message : String(error) }))
}
