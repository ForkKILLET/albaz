import type {
  AdminService,
  CreatePostCommand,
  MutationResult,
  RemovePostResult,
  UpdatePostCommand,
} from '@albaz/admin-core'

export type CreatePostIntent = Omit<CreatePostCommand, 'expectedManifestRevision'>
type ManifestMediaType = NonNullable<
  NonNullable<UpdatePostCommand['patch']['content']>['mediaType']
>

export interface UpdatePostIntent {
  id: string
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
  setBlogTitle(title: string): Promise<MutationResult>
  createPost(intent: CreatePostIntent): Promise<MutationResult & { id: string }>
  updatePost(intent: UpdatePostIntent): Promise<MutationResult>
  beginPostEdit(id: string): Promise<PostEditSession>
  commitPostEdit(
    session: PostEditSession,
    content: { text: string, mediaType: ManifestMediaType },
  ): Promise<MutationResult>
  removePost(id: string): Promise<RemovePostResult>
}

export const createAdminCliWorkflow = (
  admin: AdminService,
): AdminCliWorkflow => ({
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

  async updatePost({ id, patch }) {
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

    const snapshot = await admin.getSnapshot()
    return admin.updatePost({
      id,
      expected: {
        manifestRevision: snapshot.revision,
      },
      patch: metadataPatch,
    })
  },

  async beginPostEdit(id) {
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

  async removePost(id) {
    const snapshot = await admin.getSnapshot()
    return admin.removePost({
      id,
      expectedManifestRevision: snapshot.revision,
    })
  },
})
