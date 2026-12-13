export interface TypstDraft {
  text: string
  authorization: string
}

let worker: Worker | undefined
let nextId = 0
const pending = new Map<number, { resolve: (svg: string) => void, reject: (error: Error) => void }>()

export const renderTypstInBrowser = (path: string, endpoint: string, fonts?: string[], draft?: TypstDraft): Promise<string> => {
  if (! worker) {
    worker = new Worker(new URL('./typst.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number, svg?: string, error?: string }>) => {
      const request = pending.get(data.id)
      pending.delete(data.id)
      if (data.svg !== undefined) request?.resolve(data.svg)
      else request?.reject(new Error(data.error ?? 'Typst compilation failed'))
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
