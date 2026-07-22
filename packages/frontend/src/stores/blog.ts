import { MANIFEST_PATH, parseManifest } from '@albaz/schema'
import type { BlogManifest, PostMeta } from '@albaz/schema'

import { Bound } from '#util/decorators'
import type { Fetcher } from '#store/fetcher'
import { PostNotFoundError } from '#util/errors'

export class PostStore {
  static { Bound(PostStore) }

  readonly fetcher: Fetcher
  readonly legacyBlogTitle: string | undefined
  manifest: BlogManifest | null = null
  manifestPromise: Promise<BlogManifest> | null = null
  readonly postMetasByRoutePath = new Map<string, PostMeta>()
  readonly postContentsById = new Map<string, PostContent>()
  readonly postContentPromisesById = new Map<string, Promise<PostContent>>()

  constructor(fetcher: Fetcher, legacyBlogTitle?: string) {
    this.fetcher = fetcher
    this.legacyBlogTitle = legacyBlogTitle
  }

  async fetchManifest(): Promise<BlogManifest> {
    const raw = await this.fetcher.fetchJson<unknown>(`/${MANIFEST_PATH}`)
    const { manifest } = parseManifest(raw, {
      legacyBlogTitle: this.legacyBlogTitle,
    })
    manifest.posts.forEach(post => {
      this.postMetasByRoutePath.set(post.route.path, post)
    })
    return manifest
  }

  async fetchPostContent(post: PostMeta): Promise<PostContent> {
    const path = post.content.path
      .split('/')
      .map(segment => encodeURIComponent(segment))
      .join('/')
    const text = await this.fetcher.fetchText(`/${path}`)
    return { text, mediaType: post.content.mediaType }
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
}
