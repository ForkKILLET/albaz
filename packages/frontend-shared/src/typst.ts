export interface TypstDraft {
  text: string
  authorization: string
}

let worker: Worker | undefined
let nextId = 0
export interface TypstBrowserResult {
  svg?: string
  error?: string
  reads: { path: string, available: boolean }[]
}

export interface TypstDownload {
  ready: boolean
  bytes?: number
  total?: number
}
export interface TypstResources {
  engine: TypstDownload
  renderer: TypstDownload
  fonts: TypstDownload
  content: { ready: boolean, path: string, failed?: boolean }
  dependencies: { loaded: number, total: number, failed: number }
  packages: { loaded: number, total: number, failed: number }
}
export type TypstProgress =
  | { stage: 'prepare', resources: TypstResources }
  | { stage: 'content' | 'dependency', path: string }
  | { stage: 'compile' | 'render' }
type ProgressHandler = (progress: TypstProgress) => void
type WorkerMessage = { id: number } & (TypstBrowserResult | { progress: TypstProgress })
const pending = new Map<number, {
  resolve: (result: TypstBrowserResult) => void, reject: (error: Error) => void, report?: ProgressHandler
}>()

export interface TypstPackageOptions {
  packageEndpoint?: string
  packages?: string[]
}
export interface TypstRequest extends TypstPackageOptions {
  path: string
  endpoint: string
  fonts?: string[]
  dependencies?: string[]
  draft?: TypstDraft
}

const run = (input: TypstRequest, report?: ProgressHandler): Promise<TypstBrowserResult> => {
  if (! worker) {
    worker = new Worker(new URL('./typst.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      const request = pending.get(data.id)
      if ('progress' in data) return request?.report?.(data.progress)
      pending.delete(data.id)
      request?.resolve(data)
    }
    worker.onerror = event => {
      for (const request of pending.values()) request.reject(new Error(event.message || 'Typst worker could not start'))
      pending.clear()
      worker?.terminate()
      worker = undefined
    }
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, report })
    const packageEndpoint = input.packageEndpoint && new URL(input.packageEndpoint.replace(/\/?$/, '/'), document.baseURI).href
    worker!.postMessage({ ...input, id, packageEndpoint, packages: [...input.packages ?? []], endpoint: new URL(input.endpoint, location.href).href })
  })
}

export const compileTypstInBrowser = (path: string, endpoint: string, fonts?: string[], draft?: TypstDraft, report?: ProgressHandler, options?: TypstPackageOptions) =>
  run({ ...options, path, endpoint, fonts, draft }, report)

export const renderTypstInBrowser = async (path: string, endpoint: string, fonts?: string[], report?: ProgressHandler, dependencies?: string[], options?: TypstPackageOptions): Promise<string> => {
  const { svg, error } = await run({ ...options, path, endpoint, fonts, dependencies }, report)
  if (svg === undefined) throw new Error(error ?? 'Typst compilation failed')
  return svg
}
