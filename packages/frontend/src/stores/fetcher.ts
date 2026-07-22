import { Bound } from '#util/decorators'
import { HttpError } from '#util/errors'

export const joinDataUrl = (endpoint: string, path: string): string => {
  const endpointNormalized = endpoint.replace(/\/+$/, '')
  const pathNormalized = path.replace(/^\/+/, '')
  return `${endpointNormalized}/${pathNormalized}`
}

export class Fetcher {
  static { Bound(Fetcher) }

  readonly endpoint: string

  constructor(endpoint: string) {
    this.endpoint = endpoint
  }

  async fetch(url: string) {
    const requestUrl = joinDataUrl(this.endpoint, url)
    const response = await fetch(requestUrl)
    if (! response.ok) {
      throw new HttpError(requestUrl, response.status, response.statusText)
    }
    return response
  }

  async fetchJson<T>(url: string): Promise<T> {
    const res = await this.fetch(url)
    return res.json() as Promise<T>
  }

  async fetchText(url: string): Promise<string> {
    const res = await this.fetch(url)
    return res.text()
  }
}
