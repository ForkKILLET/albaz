import type { BlogReader } from './repository'
import type { FileStaging, ManifestV1 } from '@albaz/schema'

/** Worktree status scoped to the blog data directory; ref counts are repository-wide. */
export interface VersionedFileStatus {
  path: string
  index: string
  worktree: string
}

export interface PendingVersionFile extends VersionedFileStatus {
  patch?: string
  revision?: string
  staging?: FileStaging
  blocked?: 'unsupported' | 'shared-index'
}

export interface PendingVersionCommit {
  branch: string | null
  revision: string
  message: string
  files: PendingVersionFile[]
  assets?: { path: string, revision: string, shared: boolean, staging?: FileStaging }[]
  excluded: VersionedFileStatus[]
  manifestDiff?: { before?: ManifestV1, after: ManifestV1 }
}

export interface VersionControlStatus {
  root: string
  branch: string | null
  head: string | null
  upstream: string | null
  ahead: number | null
  behind: number | null
  files: VersionedFileStatus[]
  clean: boolean
}

export interface VersionCommit {
  hash: string
  date: string
  subject: string
}

export interface RemoteVersionHead {
  target: string
  revision: string | null
  source: 'publication' | 'upstream'
}

export interface PostVersionCommit extends VersionCommit {
  changes: string[]
  contentPath?: string
}

export type CommitPreparation = Pick<VersionControlStatus, 'head' | 'branch'>

export interface VersionCommitResult {
  state: 'committed' | 'unchanged'
  hash?: string
  message: string
  paths: string[]
}

/** Optional version management capability, separate from the writable blog repository. */
export interface VersionControlAdapter {
  status(): Promise<VersionControlStatus>
  prepare(paths: readonly string[], allowUnstaged?: readonly string[]): Promise<CommitPreparation>
  commit(paths: readonly string[], message: string, expected: CommitPreparation): Promise<VersionCommitResult>
  log(limit?: number): Promise<VersionCommit[]>
  postLog(id: string, limit: number): Promise<PostVersionCommit[]>
  reader(ref: string): Promise<BlogReader>
}

export interface PublishPlan {
  target: string
  revision: string
  reader: BlogReader
}

export interface PublishResult {
  state: 'published' | 'unchanged'
  target: string
  revision: string
}

/** Publish a prepared immutable snapshot; validation and online confirmation are workflow concerns. */
export interface PublishAdapter<Plan extends PublishPlan = PublishPlan> {
  plan(): Promise<Plan>
  publish(plan: Plan): Promise<PublishResult>
}
