import type { ManifestMediaType, ManifestPostV1, ManifestV1 } from '@albaz/schema'
import type { PublishResult, VersionCommit, VersionCommitResult } from './adapters'
export type { PendingVersionCommit, PostVersionCommit, RemoteVersionHead, VersionCommit, VersionCommitResult } from './adapters'

export type Revision = string

export interface CommitFile {
  path: string
  kind: 'added' | 'modified' | 'removed'
}

export interface CommitPostChanges {
  id: string
  title: string
  before?: ManifestPostV1
  after?: ManifestPostV1
  metadataChanged: boolean
  files: CommitFile[]
}

export interface CommitChanges {
  singleAsset?: { path: string, favicon: boolean }
  posts: CommitPostChanges[]
  otherFiles: CommitFile[]
  manifest?: CommitFile
  blog?: { before?: ManifestV1['blog'], after?: ManifestV1['blog'] }
}

export interface CommitRewordPlan {
  branch: string
  head: string
  hash: string
  count: number
  message: string
  suggestion: string | null
}

export interface CommitRewordResult {
  state: 'rewritten' | 'unchanged'
  hash: string
  head: string
  backupRef?: string
}

export interface BlogSnapshot {
  manifest: ManifestV1
  revision: Revision
}

export interface ContentSnapshot {
  text: string
  revision: Revision
}

export interface ImportableFile {
  path: string
  mediaType: ManifestMediaType
}

export interface PostSnapshot {
  post: ManifestPostV1
  manifestRevision: Revision
  content: ContentSnapshot
}

export interface PostVersionComparison {
  local: Pick<PostSnapshot, 'post' | 'content'> | undefined
  remote: Pick<PostSnapshot, 'post' | 'content'> | undefined
  differences: string[]
  remoteRevisionMismatch: boolean
}

export type DeploymentState = 'published' | 'changed' | 'unpublished' | 'remote-only' | 'unknown'

export interface PostDeployment {
  state: DeploymentState
  direction?: 'local-newer' | 'local-older'
  differences: string[]
  localRevision: string | null
  remoteRevision: string | null
  remoteRevisionSource: 'manifest' | 'content' | null
  message?: string
}

export interface DeploymentEntry {
  post: ManifestPostV1
  deployment: PostDeployment
}

export interface DeploymentReport {
  manifestRevision: Revision
  remoteManifestRevision: Revision | null
  checkedAt: string
  error?: string
  manifestMatches: boolean
  posts: DeploymentEntry[]
}

export interface DependencyDeploymentReport {
  count: number
  issues: { path: string, state: 'missing' | 'changed' | 'local-missing' | 'unknown' }[]
}

export interface PublicationConfirmation {
  state: 'confirmed' | 'pending' | 'unknown' | 'timeout' | 'not-configured'
  report?: DeploymentReport
  dependencies?: DependencyDeploymentReport
  message?: string
}

export interface PublicationPreview {
  plan: {
    target: string
    revision: string
    remoteRevision: string | null
    sourceBranch: string
    settingsRevision?: string
    commits: readonly VersionCommit[]
  }
  focusedCommits?: string[]
  warnings: ValidationIssue[]
  deployment: PublicationConfirmation
}

export type PublicationResult = PublishResult & Pick<PublicationPreview, 'plan' | 'warnings'>

export type FileChangeKind = 'created' | 'modified' | 'deleted'

export interface FileChange {
  path: string
  kind: FileChangeKind
}

export interface ContentMovePlan {
  id: string
  sourcePath: string
  destinationPath: string
  manifestRevision: string
  contentRevisions: Record<string, string>
  affectedPosts: { id: string, contentPath: string, destinationPath: string, before: string, after: string, rewrittenLinks: number }[]
  changes: FileChange[]
  warnings: string[]
}

export type ContentMoveResult = MutationResult & { moves: { from: string, to: string }[], plan: ContentMovePlan }

export interface MutationResult {
  manifestRevision: Revision
  contentRevision?: Revision
  changes: FileChange[]
  gitCommit?: VersionCommitResult
}

export interface RemovePostResult extends MutationResult {
  retainedContentPath: string
}

export interface ContentWrite {
  path: string
  text: string
  expectedRevision: Revision | null
}

export interface ContentRevisionCheck {
  path: string
  expectedRevision: Revision
}

export interface RepositoryMutation {
  expectedManifestRevision: Revision
  manifest: ManifestV1
  content?: ContentWrite
  contentWrites?: Array<ContentWrite | { path: string, text: null, expectedRevision: Revision }>
  contentChecks?: ContentRevisionCheck[]
}

export type PostContentState =
  | 'clean'
  | 'uninitialized'
  | 'modified'
  | 'missing'
  | 'unreadable'
  | 'outside-data-root'

export interface PostContentStatus {
  id: string
  routePath: string
  contentPath: string
  recordedRevision: Revision | null
  actualRevision: Revision | null
  state: PostContentState
  message?: string
}

export interface ContentStatusReport {
  clean: boolean
  manifestRevision: Revision
  posts: PostContentStatus[]
}

export type ContentSyncState = 'clean' | 'initialized' | 'updated'

export interface ContentSyncEntry {
  id: string
  routePath: string
  contentPath: string
  previousRevision: Revision | null
  revision: Revision
  state: ContentSyncState
}

export interface ContentSyncResult extends MutationResult {
  posts: ContentSyncEntry[]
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
  | 'content_revision_missing'
  | 'content_revision_mismatch'
  | 'content_link_invalid'
  | 'content_post_link_missing'
  | 'content_dependency_unavailable'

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
