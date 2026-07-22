import type { ManifestPostV1, ManifestV1 } from '@albaz/schema'

export type Revision = string

export interface BlogSnapshot {
  manifest: ManifestV1
  revision: Revision
}

export interface ContentSnapshot {
  text: string
  revision: Revision
}

export interface PostSnapshot {
  post: ManifestPostV1
  manifestRevision: Revision
  content: ContentSnapshot
}

export type FileChangeKind = 'created' | 'modified'

export interface FileChange {
  path: string
  kind: FileChangeKind
}

export interface MutationResult {
  manifestRevision: Revision
  contentRevision?: Revision
  changes: FileChange[]
}

export interface RemovePostResult extends MutationResult {
  retainedContentPath: string
}

export interface ContentWrite {
  path: string
  text: string
  expectedRevision: Revision | null
}

export interface RepositoryMutation {
  expectedManifestRevision: Revision
  manifest: ManifestV1
  content?: ContentWrite
}

export type ValidationSeverity = 'error' | 'warning'

export type ValidationIssueCode =
  | 'manifest_unreadable'
  | 'manifest_outside_data_root'
  | 'manifest_invalid_json'
  | 'manifest_invalid'
  | 'content_missing'
  | 'content_unreadable'
  | 'content_not_file'
  | 'content_outside_data_root'
  | 'content_empty'

export interface ValidationIssue {
  severity: ValidationSeverity
  code: ValidationIssueCode
  message: string
  path?: string
  postId?: string
}

export interface ValidationReport {
  valid: boolean
  issues: ValidationIssue[]
}
