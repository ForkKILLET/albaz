import {
  MANIFEST_PATH,
  parseManifest,
  resolveContentLink,
} from '@albaz/schema'
import type { BlogManifest, PostMeta } from '@albaz/schema'

import { Bound } from '#util/decorators'
import { joinDataUrl, type Fetcher } from '#store/fetcher'
import { PostNotFoundError } from '#util/errors'
import type { MarkdownLinkKind } from '@albaz/frontend-shared'

type PostRouteHref = (routePath: string, suffix: string) => string

const encodeContentPath = (path: string): string => path
  .split('/')
  .map(segment => encodeURIComponent(segment))
  .join('/')

export class PostStore {
  static { Bound(PostStore) }

  readonly fetcher: Fetcher
  manifest: BlogManifest | null = null
  manifestPromise: Promise<BlogManifest> | null = null
  readonly postMetasByRoutePath = new Map<string, PostMeta>()
  readonly postMetasByContentPath = new Map<string, PostMeta>()
  readonly postContentsById = new Map<string, PostContent>()
  readonly postContentPromisesById = new Map<string, Promise<PostContent>>()

  constructor(fetcher: Fetcher) {
    this.fetcher = fetcher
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
    const path = encodeContentPath(post.content.path)
    const text = await this.fetcher.fetchText(`/${path}`)
    return { text, mediaType: post.content.mediaType, post }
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
    }
  }
}

export interface PostContent {
  text: string
  mediaType: PostMeta['content']['mediaType']
  post: PostMeta
}
