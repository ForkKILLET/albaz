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

const pending = new Map<number, { resolve: (result: TypstBrowserResult) => void, reject: (error: Error) => void }>()

export const compileTypstInBrowser = (path: string, endpoint: string, fonts?: string[], draft?: TypstDraft): Promise<TypstBrowserResult> => {
  if (! worker) {
    worker = new Worker(new URL('./typst.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<TypstBrowserResult & { id: number }>) => {
      const request = pending.get(data.id)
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
    pending.set(id, { resolve, reject })
    worker!.postMessage({ id, path, endpoint: new URL(endpoint, location.href).href, fonts, draft })
  })
}

export const renderTypstInBrowser = async (path: string, endpoint: string, fonts?: string[]): Promise<string> => {
  const { svg, error } = await compileTypstInBrowser(path, endpoint, fonts)
  if (svg === undefined) throw new Error(error ?? 'Typst compilation failed')
  return svg
}
