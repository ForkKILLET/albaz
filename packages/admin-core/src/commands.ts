import type { BlogFooter, ContentDependency, ManifestMediaType } from '@albaz/schema'

import type { Revision } from './models'

export interface UpdateBlogCommand {
  expectedManifestRevision: Revision
  title?: string
  favicon?: string | null
  footer?: BlogFooter | null
}

export interface CreatePostCommand {
  expectedManifestRevision: Revision
  title: string
  summary: string
  tags: string[]
  routePath: string
  dependencies?: ContentDependency[]
  typstPackages?: string[]
  content: {
    path: string
    mediaType: ManifestMediaType
    text: string
  }
  createdAt?: string
}

export interface ImportPostCommand extends Omit<CreatePostCommand, 'content'> {
  contentPath: string
  expectedContentRevision: Revision
}

export interface UpdatePostCommand {
  id: string
  expected: {
    manifestRevision: Revision
    contentRevision?: Revision
  }
  patch: {
    title?: string
    summary?: string
    tags?: string[]
    routePath?: string
    dependencies?: ContentDependency[]
    typstPackages?: string[]
    content?: {
      text: string
      mediaType?: ManifestMediaType
    }
  }
}

export interface RemovePostCommand {
  id: string
  expectedManifestRevision: Revision
}

export interface SyncContentCommand {
  expectedManifestRevision: Revision
  ids?: string[]
  contentRevisions?: Record<string, Revision>
}
