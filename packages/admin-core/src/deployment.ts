import { isDeepStrictEqual } from 'node:util'
import { MANIFEST_PATH, MANIFEST_VERSION, ManifestV1, ManifestRelativePath, RUNTIME_CONFIG_PATH, RuntimeConfigV1 } from '@albaz/schema'
import type { ManifestPostV1 } from '@albaz/schema'
import type { BlogReader } from './repository'
import type { BlogSnapshot, ContentSnapshot } from './models'
import { revisionOf } from './revision'

export const httpDirectoryUrl = (value: string): URL => {
  const url = new URL(value)
  if (! ['http:', 'https:'].includes(url.protocol) || url.search || url.hash) throw new Error(`Expected an HTTP directory URL: ${value}`)
  if (! url.pathname.endsWith('/')) url.pathname += '/'
  return url
}

const readBytes = async (url: URL, request: typeof fetch): Promise<Uint8Array> => {
  const response = await request(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(15_000) })
  if (! response.ok) throw new Error(`HTTP ${response.status}: ${url}`)
  return new Uint8Array(await response.arrayBuffer())
}

export const discoverDataEndpoint = async (site: string, request: typeof fetch = fetch): Promise<string> => {
  const base = httpDirectoryUrl(site)
  const response = await request(new URL(RUNTIME_CONFIG_PATH, base), { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(15_000) })
  if (! response.ok) throw new Error(`HTTP ${response.status}: ${site}/${RUNTIME_CONFIG_PATH}`)
  const config = RuntimeConfigV1.parse(await response.json())
  const siteBase = response.url ? new URL('../', response.url) : base
  return httpDirectoryUrl(new URL(config.dataEndpoint, siteBase).href).href
}

export class HttpBlogReader implements BlogReader {
  readonly endpoint: URL
  readonly request: typeof fetch

  constructor(endpoint: string, request: typeof fetch = fetch) {
    this.endpoint = httpDirectoryUrl(endpoint)
    this.request = request
  }

  private read(path: string) {
    const encoded = path === MANIFEST_PATH ? MANIFEST_PATH : ManifestRelativePath.parse(path).split('/').map(encodeURIComponent).join('/')
    return readBytes(new URL(`./${encoded}`, this.endpoint), this.request)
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
}

export type DeploymentState = 'published' | 'changed' | 'unpublished' | 'remote-only' | 'unknown'

export interface PostDeployment {
  state: DeploymentState
  differences: string[]
  localRevision: string | null
  remoteRevision: string | null
  remoteRevisionSource: 'manifest' | 'content' | null
  message?: string
}

export interface DeploymentEntry {
  post: ManifestPostV1
  deployment: PostDeployment
}

export const metadataDifferences = (local: ManifestPostV1, remote: ManifestPostV1): string[] => {
  const { content: lc, ...lm } = local
  const { content: rc, ...rm } = remote
  const { revision: _lr, ...lcontent } = lc
  const { revision: _rr, ...rcontent } = rc
  return [
    ...Object.keys({ ...lm, ...rm }).filter(key => ! isDeepStrictEqual(lm[key], rm[key])),
    ...Object.keys({ ...lcontent, ...rcontent }).filter(key => ! isDeepStrictEqual(lcontent[key], rcontent[key])).map(key => `content.${key}`),
  ]
}

export const compareBlogs = async (local: BlogReader, remote: BlogReader, options: { verify?: boolean, ids?: readonly string[] } = {}) => {
  const snapshot = await local.readManifest()
  let deployed: BlogSnapshot | undefined
  let error: string | undefined
  try { deployed = await remote.readManifest() }
  catch (cause) { error = cause instanceof Error ? cause.message : String(cause) }
  const localPosts = snapshot.manifest.posts.filter(post => ! options.ids || options.ids.includes(post.id))
  const remotePosts = new Map(deployed?.manifest.posts.map(post => [post.id, post]))
  const posts: DeploymentEntry[] = []
  for (const post of localPosts) {
    const other = remotePosts.get(post.id)
    const status: PostDeployment = { state: deployed ? other ? 'published' : 'unpublished' : 'unknown', differences: [], localRevision: null, remoteRevision: null, remoteRevisionSource: null, ...(error ? { message: error } : {}) }
    try {
      status.localRevision = (await local.readContent(post.content.path)).revision
      if (other) {
        status.differences = metadataDifferences(post, other)
        const verify = options.verify || ! other.content.revision
        status.remoteRevision = verify ? (await remote.readContent(other.content.path)).revision : other.content.revision!
        status.remoteRevisionSource = verify ? 'content' : 'manifest'
        if (status.localRevision !== status.remoteRevision) status.differences.push('content.revision')
        if (verify && other.content.revision && other.content.revision !== status.remoteRevision) {
          status.state = 'unknown'
          status.message = 'Remote content does not match its manifest revision'
        }
        else status.state = status.differences.length ? 'changed' : 'published'
      }
    }
    catch (cause) {
      status.state = 'unknown'
      status.message = cause instanceof Error ? cause.message : String(cause)
    }
    posts.push({ post, deployment: status })
  }
  if (! options.ids) for (const post of remotePosts.values()) {
    if (snapshot.manifest.posts.some(local => local.id === post.id)) continue
    const deployment: PostDeployment = { state: 'remote-only', differences: [], localRevision: null, remoteRevision: post.content.revision ?? null, remoteRevisionSource: post.content.revision ? 'manifest' : null }
    if (options.verify || ! post.content.revision) {
      try {
        deployment.remoteRevision = (await remote.readContent(post.content.path)).revision
        deployment.remoteRevisionSource = 'content'
        if (post.content.revision && post.content.revision !== deployment.remoteRevision) {
          deployment.state = 'unknown'
          deployment.message = 'Remote content does not match its manifest revision'
        }
      }
      catch (cause) {
        deployment.state = 'unknown'
        deployment.message = String(cause)
      }
    }
    posts.push({ post, deployment })
  }
  return { manifestRevision: snapshot.revision, remoteManifestRevision: deployed?.revision ?? null, checkedAt: new Date().toISOString(), error, posts }
}

export const comparePost = async (local: BlogReader, remote: BlogReader, id: string) => {
  const [before, after] = await Promise.all([remote.readManifest(), local.readManifest()])
  const localPost = after.manifest.posts.find(post => post.id === id)
  const remotePost = before.manifest.posts.find(post => post.id === id)
  const [localContent, remoteContent] = await Promise.all([
    localPost && local.readContent(localPost.content.path),
    remotePost && remote.readContent(remotePost.content.path),
  ])
  const differences = localPost && remotePost ? metadataDifferences(localPost, remotePost) : []
  if (localContent && remoteContent && localContent.revision !== remoteContent.revision) differences.push('content.revision')
  return {
    local: localPost && { post: localPost, content: localContent! },
    remote: remotePost && { post: remotePost, content: remoteContent! },
    differences,
    remoteRevisionMismatch: !! (remotePost?.content.revision && remotePost.content.revision !== remoteContent?.revision),
  }
}
