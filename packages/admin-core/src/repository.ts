import type {
  BlogSnapshot,
  ContentSnapshot,
  ImportableFile,
  MutationResult,
  RepositoryMutation,
  ValidationReport,
} from './models'

export interface BlogReader {
  readManifest(): Promise<BlogSnapshot>
  readContent(contentPath: string): Promise<ContentSnapshot>
  /** Hash exact bytes of a declared public dependency, or return null if it is absent. */
  readDependencyRevision(path: string): Promise<string | null>
}

export interface BlogRepository extends BlogReader {
  validate(): Promise<ValidationReport>
  apply(mutation: RepositoryMutation): Promise<MutationResult>
  assertNewContentPath?(contentPath: string): Promise<void>
  listImportableFiles?(): Promise<ImportableFile[]>
  readImportableFile?(path: string): Promise<ImportableFile & ContentSnapshot>
}
