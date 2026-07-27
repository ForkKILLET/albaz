import type {
  AdminService,
  CreatePostCommand,
  MutationResult,
  RemovePostResult,
  UpdatePostCommand,
} from '@albaz/admin-core'

export type CreatePostIntent = Omit<CreatePostCommand, 'expectedManifestRevision'>

export interface UpdatePostIntent {
  id: string
  patch: Omit<UpdatePostCommand['patch'], 'content'> & {
    content?: {
      text?: string
      mediaType?: NonNullable<UpdatePostCommand['patch']['content']>['mediaType']
    }
  }
}

export interface AdminCliWorkflow {
  setBlogTitle(title: string): Promise<MutationResult>
  createPost(intent: CreatePostIntent): Promise<MutationResult & { id: string }>
  updatePost(intent: UpdatePostIntent): Promise<MutationResult>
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

  async removePost(id) {
    const snapshot = await admin.getSnapshot()
    return admin.removePost({
      id,
      expectedManifestRevision: snapshot.revision,
    })
  },
})
