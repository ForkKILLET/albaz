import type {
  AdminService,
  ContentStatusReport,
  ContentSyncResult,
  CreatePostCommand,
  MutationResult,
  PostSnapshot,
  RemovePostResult,
  UpdatePostCommand,
} from '@albaz/admin-core'
import { PostNotFoundError } from '@albaz/admin-core'
import type { ManifestV1 } from '@albaz/schema'

import type { PostReference } from './reference'

export type CreatePostIntent = Omit<CreatePostCommand, 'expectedManifestRevision'>
type ManifestMediaType = NonNullable<
  NonNullable<UpdatePostCommand['patch']['content']>['mediaType']
>

export interface UpdatePostIntent {
  reference: PostReference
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
  getContentStatus(reference?: PostReference): Promise<ContentStatusReport>
  syncContent(reference?: PostReference): Promise<ContentSyncResult>
  getPost(reference: PostReference): ReturnType<AdminService['getPost']>
  setBlogTitle(title: string): Promise<MutationResult>
  setBlogFooter(html: string): Promise<MutationResult>
  unsetBlogFooter(): Promise<MutationResult>
  createPost(intent: CreatePostIntent): Promise<MutationResult & { id: string }>
  updatePost(intent: UpdatePostIntent): Promise<MutationResult>
  commitPostUpdate(
    current: PostSnapshot,
    patch: UpdatePostIntent['patch'],
  ): Promise<MutationResult>
  beginPostEdit(reference: PostReference): Promise<PostEditSession>
  commitPostEdit(
    session: PostEditSession,
    content: { text: string, mediaType: ManifestMediaType },
  ): Promise<MutationResult>
  removePost(reference: PostReference): Promise<RemovePostResult>
}

const resolvePostId = (
  manifest: ManifestV1,
  reference: PostReference,
): string => {
  const post = reference.kind === 'id'
    ? manifest.posts.find(post => post.id === reference.value)
    : manifest.posts.find(post => post.route.path === reference.value)
  if (! post) throw new PostNotFoundError(reference.value)
  return post.id
}

export const createAdminCliWorkflow = (
  admin: AdminService,
): AdminCliWorkflow => ({
  async getContentStatus(reference) {
    if (! reference) return admin.getContentStatus()
    const snapshot = await admin.getSnapshot()
    return admin.getContentStatus([
      resolvePostId(snapshot.manifest, reference),
    ])
  },

  async syncContent(reference) {
    const snapshot = await admin.getSnapshot()
    return admin.syncContent({
      expectedManifestRevision: snapshot.revision,
      ...(reference
        ? { ids: [resolvePostId(snapshot.manifest, reference)] }
        : {}),
    })
  },

  async getPost(reference) {
    const snapshot = await admin.getSnapshot()
    return admin.getPost(resolvePostId(snapshot.manifest, reference))
  },

  async setBlogTitle(title) {
    const snapshot = await admin.getSnapshot()
    return admin.updateBlog({
      expectedManifestRevision: snapshot.revision,
      title,
    })
  },

  async setBlogFooter(html) {
    const snapshot = await admin.getSnapshot()
    return admin.updateBlog({
      expectedManifestRevision: snapshot.revision,
      footer: { html },
    })
  },

  async unsetBlogFooter() {
    const snapshot = await admin.getSnapshot()
    return admin.updateBlog({
      expectedManifestRevision: snapshot.revision,
      footer: null,
    })
  },

  async createPost(intent) {
    const snapshot = await admin.getSnapshot()
    return admin.createPost({
      ...intent,
      expectedManifestRevision: snapshot.revision,
    })
  },

  async updatePost({ reference, patch }) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, reference)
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

  async beginPostEdit(reference) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, reference)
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

  async removePost(reference) {
    const snapshot = await admin.getSnapshot()
    const id = resolvePostId(snapshot.manifest, reference)
    return admin.removePost({
      id,
      expectedManifestRevision: snapshot.revision,
    })
  },
})
