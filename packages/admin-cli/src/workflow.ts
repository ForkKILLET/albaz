import type {
  AdminService,
  CreatePostCommand,
  MutationResult,
  PostSnapshot,
  RemovePostResult,
  UpdatePostCommand,
} from '@albaz/admin-core'
import { PostNotFoundError } from '@albaz/admin-core'
import type { ManifestV1 } from '@albaz/schema'

import { AmbiguousPostSelectorError } from './errors'

export type CreatePostIntent = Omit<CreatePostCommand, 'expectedManifestRevision'>
type ManifestMediaType = NonNullable<
  NonNullable<UpdatePostCommand['patch']['content']>['mediaType']
>

export interface UpdatePostIntent {
  selector: string
  patch: Omit<UpdatePostCommand['patch'], 'content'> & {
    content?: {
      text?: string
      mediaType?: NonNullable<UpdatePostCommand['patch']['content']>['mediaType']
    }
  }
}

export interface PostEditSession {
  id: string
  contentPath: string
  mediaType: ManifestMediaType
  text: string
  manifestRevision: string
  contentRevision: string
}

export interface AdminCliWorkflow {
  getPost(selector: string): ReturnType<AdminService['getPost']>
  setBlogTitle(title: string): Promise<MutationResult>
  createPost(intent: CreatePostIntent): Promise<MutationResult & { id: string }>
  updatePost(intent: UpdatePostIntent): Promise<MutationResult>
  commitPostUpdate(
    current: PostSnapshot,
    patch: UpdatePostIntent['patch'],
  ): Promise<MutationResult>
  beginPostEdit(selector: string): Promise<PostEditSession>
  commitPostEdit(
    session: PostEditSession,
    content: { text: string, mediaType: ManifestMediaType },
  ): Promise<MutationResult>
  removePost(selector: string): Promise<RemovePostResult>
}

const resolvePostId = (
  manifest: ManifestV1,
  selector: string,
): string => {
  const idMatch = manifest.posts.find(post => post.id === selector)
  const routeMatch = manifest.posts.find(post => post.route.path === selector)
  if (idMatch && routeMatch && idMatch.id !== routeMatch.id) {
    throw new AmbiguousPostSelectorError(selector, [
      { id: idMatch.id, routePath: idMatch.route.path },
      { id: routeMatch.id, routePath: routeMatch.route.path },
    ])
  }
  const id = idMatch?.id ?? routeMatch?.id
  if (! id) throw new PostNotFoundError(selector)
  return id
}

export const createAdminCliWorkflow = (
  admin: AdminService,
): AdminCliWorkflow => ({
  async getPost(selector) {
    const snapshot = await admin.getSnapshot()
    return admin.getPost(resolvePostId(snapshot.manifest, selector))
  },

  async setBlogTitle(title) {
    const snapshot = await admin.getSnapshot()
    return admin.updateBlog({
      expectedManifestRevision: snapshot.revision,
      title,
    })
  },

  async createPost(intent) {
    const snapshot = await admin.getSnapshot()
    return admin.createPost({
      ...intent,
      expectedManifestRevision: snapshot.revision,
    })
  },

  async updatePost({ selector, patch }) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, selector)
    const { content, ...metadataPatch } = patch
    if (content) {
      const current = await admin.getPost(id)
      return admin.updatePost({
        id,
        expected: {
          manifestRevision: current.manifestRevision,
          contentRevision: current.content.revision,
        },
        patch: {
          ...metadataPatch,
          content: {
            text: content.text ?? current.content.text,
            mediaType: content.mediaType,
          },
        },
      })
    }

    return admin.updatePost({
      id,
      expected: {
        manifestRevision: snapshot.revision,
      },
      patch: metadataPatch,
    })
  },

  commitPostUpdate(current, patch) {
    const { content, ...metadataPatch } = patch
    return admin.updatePost({
      id: current.post.id,
      expected: {
        manifestRevision: current.manifestRevision,
        ...(content
          ? { contentRevision: current.content.revision }
          : {}),
      },
      patch: {
        ...metadataPatch,
        ...(content
          ? {
              content: {
                text: content.text ?? current.content.text,
                mediaType: content.mediaType,
              },
            }
          : {}),
      },
    })
  },

  async beginPostEdit(selector) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, selector)
    const current = await admin.getPost(id)
    return {
      id,
      contentPath: current.post.content.path,
      mediaType: current.post.content.mediaType,
      text: current.content.text,
      manifestRevision: current.manifestRevision,
      contentRevision: current.content.revision,
    }
  },

  commitPostEdit(session, content) {
    return admin.updatePost({
      id: session.id,
      expected: {
        manifestRevision: session.manifestRevision,
        contentRevision: session.contentRevision,
      },
      patch: { content },
    })
  },

  async removePost(selector) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, selector)
    return admin.removePost({
      id,
      expectedManifestRevision: snapshot.revision,
    })
  },
})
