import type {
  BlogSnapshot,
  ContentSnapshot,
  MutationResult,
  RepositoryMutation,
  ValidationReport,
} from './models'

export interface BlogReader {
  readManifest(): Promise<BlogSnapshot>
  readContent(contentPath: string): Promise<ContentSnapshot>
}

export interface BlogRepository extends BlogReader {
  validate(): Promise<ValidationReport>
  apply(mutation: RepositoryMutation): Promise<MutationResult>
  assertNewContentPath?(contentPath: string): Promise<void>
}
