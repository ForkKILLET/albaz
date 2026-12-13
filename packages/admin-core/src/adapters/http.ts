import { ContentDependency, MANIFEST_PATH, MANIFEST_VERSION, ManifestV1, ManifestRelativePath, RUNTIME_CONFIG_PATH, RuntimeConfigV1 } from '@albaz/schema'
import type { BlogReader } from '../repository'
import type { BlogSnapshot, ContentSnapshot } from '../models'
import { revisionOf } from '../revision'

export const httpDirectoryUrl = (value: string): URL => {
  const url = new URL(value)
  if (! ['http:', 'https:'].includes(url.protocol) || url.search || url.hash) throw new Error(`Expected an HTTP directory URL: ${value}`)
  if (! url.pathname.endsWith('/')) url.pathname += '/'
  return url
}

const requestSignal = (signal?: AbortSignal): AbortSignal => signal
  ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  : AbortSignal.timeout(15_000)

export const discoverDataEndpoint = async (site: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<string> => {
  const base = httpDirectoryUrl(site)
  const response = await request(new URL(RUNTIME_CONFIG_PATH, base), { headers: { 'Cache-Control': 'no-cache' }, signal: requestSignal(signal) })
  if (! response.ok) throw new Error(`HTTP ${response.status}: ${site}/${RUNTIME_CONFIG_PATH}`)
  const config = RuntimeConfigV1.parse(await response.json())
  const siteBase = response.url ? new URL('../', response.url) : base
  return httpDirectoryUrl(new URL(config.dataEndpoint, siteBase).href).href
}

export class HttpBlogReader implements BlogReader {
  readonly endpoint: URL
  readonly request: typeof fetch
  readonly signal?: AbortSignal

  constructor(endpoint: string, request: typeof fetch = fetch, signal?: AbortSignal) {
    this.endpoint = httpDirectoryUrl(endpoint)
    this.request = request
    this.signal = signal
  }

  private read(path: string, allowMissing?: false): Promise<Uint8Array>
  private read(path: string, allowMissing: true): Promise<Uint8Array | null>
  private async read(path: string, allowMissing = false): Promise<Uint8Array | null> {
    const encoded = path === MANIFEST_PATH ? MANIFEST_PATH : ManifestRelativePath.parse(path).split('/').map(encodeURIComponent).join('/')
    const url = new URL(`./${encoded}`, this.endpoint)
    const response = await this.request(url, { headers: { 'Cache-Control': 'no-cache' }, signal: requestSignal(this.signal) })
    if (! response.ok) {
      await response.body?.cancel()
      if (allowMissing && (response.status === 404 || response.status === 410)) return null
      throw new Error(`HTTP ${response.status}: ${url}`)
    }
    return new Uint8Array(await response.arrayBuffer())
  }

  async readManifest(): Promise<BlogSnapshot> {
    const bytes = await this.read(MANIFEST_PATH)
    const input: unknown = JSON.parse(Buffer.from(bytes).toString('utf8'))
    const version = typeof input === 'object' && input !== null ? Reflect.get(input, 'version') : undefined
    if (version !== MANIFEST_VERSION) throw new Error(`Remote manifest must use version ${MANIFEST_VERSION} (received ${version ?? 'unversioned'}); deploy the current manifest first`)
    const parsed = ManifestV1.safeParse(input)
    if (! parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`Invalid remote manifest: ${issue.path.join('.')}: ${issue.message}`)
    }
    return { manifest: parsed.data, revision: revisionOf(bytes) }
  }

  async readContent(path: string): Promise<ContentSnapshot> {
    const bytes = await this.read(path)
    return { text: Buffer.from(bytes).toString('utf8'), revision: revisionOf(bytes) }
  }

  async readDependencyRevision(path: string): Promise<string | null> {
    const bytes = await this.read(ContentDependency.shape.path.parse(path), true)
    return bytes && revisionOf(bytes)
  }
}
