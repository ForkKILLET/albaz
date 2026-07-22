import { PostNotFoundError } from './errors'
import type { BlogSnapshot, PostSnapshot, ValidationReport } from './models'
import type { BlogRepository } from './repository'

export interface AdminServiceOptions {
  repository: BlogRepository
}

export class AdminService {
  readonly repository: BlogRepository

  constructor({ repository }: AdminServiceOptions) {
    this.repository = repository
  }

  getSnapshot(): Promise<BlogSnapshot> {
    return this.repository.readManifest()
  }

  async getPost(id: string): Promise<PostSnapshot> {
    const snapshot = await this.getSnapshot()
    const post = snapshot.manifest.posts.find(candidate => candidate.id === id)
    if (! post) throw new PostNotFoundError(id)

    return {
      post,
      manifestRevision: snapshot.revision,
      content: await this.repository.readContent(post.content.path),
    }
  }

  validate(): Promise<ValidationReport> {
    return this.repository.validate()
  }
}

export const createAdminService = (options: AdminServiceOptions): AdminService =>
  new AdminService(options)
