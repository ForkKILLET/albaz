import {
  MANIFEST_PATH,
  parseManifest,
  resolveContentLink,
  TypstArtifact,
  typstArtifactPath,
} from '@albaz/schema'
import type { BlogManifest, PostMeta, RuntimeConfigV1 } from '@albaz/schema'

import { Bound } from '#util/decorators'
import { joinDataUrl, type Fetcher } from '#store/fetcher'
import { PostNotFoundError } from '#util/errors'
import type { MarkdownLinkKind } from '@albaz/frontend-shared'
import type { TypstProgress } from '@albaz/frontend-shared/typst'
import { shallowReactive } from 'vue'

export type PostProgress = TypstProgress | { stage: 'artifact', path: string } | { stage: 'index' | 'worker' }

type PostRouteHref = (routePath: string, suffix: string) => string

const encodeContentPath = (path: string): string => path
  .split('/')
  .map(segment => encodeURIComponent(segment))
  .join('/')

export class PostStore {
  static { Bound(PostStore) }

  readonly fetcher: Fetcher
  readonly typst: RuntimeConfigV1['typst']
  manifest: BlogManifest | null = null
  manifestPromise: Promise<BlogManifest> | null = null
  readonly postMetasByRoutePath = new Map<string, PostMeta>()
  readonly postMetasByContentPath = new Map<string, PostMeta>()
  readonly postContentsById = new Map<string, PostContent>()
  readonly postContentPromisesById = new Map<string, Promise<PostContent>>()
  readonly progress = shallowReactive(new Map<string, PostProgress>())

  constructor(fetcher: Fetcher, typst?: RuntimeConfigV1['typst']) {
    this.fetcher = fetcher
    this.typst = typst
  }

  async fetchManifest(): Promise<BlogManifest> {
    const raw = await this.fetcher.fetchJson<unknown>(`/${MANIFEST_PATH}`)
    const { manifest } = parseManifest(raw)
    manifest.posts.forEach(post => {
      this.postMetasByRoutePath.set(post.route.path, post)
      this.postMetasByContentPath.set(post.content.path, post)
    })
    return manifest
  }

  async fetchPostContent(post: PostMeta): Promise<PostContent> {
    const report = (progress: PostProgress) => this.progress.set(post.route.path, progress)
    if (post.content.mediaType === 'text/typst') {
      const browser = this.typst?.render === 'browser'
      report(browser ? { stage: 'worker' } : { stage: 'artifact', path: post.content.path })
      const text = browser
        ? await (await import('@albaz/frontend-shared/typst')).renderTypstInBrowser(
            post.content.path, this.fetcher.endpoint, this.typst.fonts, report,
            post.content.dependencies?.map(file => file.path),
            { packageEndpoint: this.typst.packages?.endpoint, packages: post.content.typst?.packages },
          )
        : await this.fetchTypstArtifact(post)
      return { text, mediaType: 'text/typst', post }
    }
    const path = encodeContentPath(post.content.path)
    report({ stage: 'content', path: post.content.path })
    const text = await this.fetcher.fetchText(`/${path}`)
    return { text, mediaType: post.content.mediaType, post }
  }

  private async fetchTypstArtifact(post: PostMeta): Promise<string> {
    const url = './' + typstArtifactPath(encodeContentPath(post.content.path))
    const response = await fetch(url)
    if (response.status === 422) throw new Error(await response.text())
    if (! response.ok) throw new Error(`Missing Typst output for ${post.content.path}. Rebuild or export the site.`)
    const { html, revision } = TypstArtifact.parse(await response.json())
    if (post.content.revision && revision !== post.content.revision) throw new Error(`Typst output is out of date for ${post.content.path}. Rebuild or export the site.`)
    const document = new DOMParser().parseFromString(html, 'text/html')
    return [...document.head.querySelectorAll('style')].map(style => style.outerHTML).join('') + document.body.innerHTML
  }

  resolveContentHref(
    post: PostMeta,
    href: string,
    kind: MarkdownLinkKind,
    postRouteHref: PostRouteHref,
  ): string {
    const resolved = resolveContentLink(
      href,
      post.content.path,
      this.postMetasByContentPath,
    )

    if (resolved.kind === 'same-document') {
      return postRouteHref(post.route.path, resolved.suffix)
    }
    if (resolved.kind !== 'relative') {
      return href
    }
    if (kind === 'link' && resolved.post) {
      return postRouteHref(resolved.post.route.path, resolved.suffix)
    }

    return joinDataUrl(
      this.fetcher.endpoint,
      encodeContentPath(resolved.contentPath),
    ) + resolved.suffix
  }

  resolveFavicon(favicon: string): string {
    if (/^https?:\/\//i.test(favicon)) return favicon
    const path = encodeContentPath(favicon)
    return path.startsWith('/') ? path : joinDataUrl(this.fetcher.endpoint, path)
  }

  async getManifest(): Promise<BlogManifest> {
    if (this.manifest) return this.manifest
    this.manifestPromise ??= this.fetchManifest()

    try {
      return this.manifest = await this.manifestPromise
    }
    finally {
      this.manifestPromise = null
    }
  }

  async getPostMeta(routePath: string): Promise<PostMeta> {
    await this.getManifest()
    const meta = this.postMetasByRoutePath.get(routePath)
    if (! meta) throw new PostNotFoundError(routePath)
    return meta
  }

  async getPostContent(routePath: string): Promise<PostContent> {
    const post = await this.getPostMeta(routePath)
    const cached = this.postContentsById.get(post.id)
    if (cached) return cached

    let pending = this.postContentPromisesById.get(post.id)
    if (! pending) {
      pending = this.fetchPostContent(post)
      this.postContentPromisesById.set(post.id, pending)
    }

    try {
      const content = await pending
      this.postContentsById.set(post.id, content)
      return content
    }
    finally {
      this.postContentPromisesById.delete(post.id)
      this.progress.delete(post.route.path)
    }
  }
}

export interface PostContent {
  text: string
  mediaType: PostMeta['content']['mediaType']
  post: PostMeta
}
