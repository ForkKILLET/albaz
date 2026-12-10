import type {
  BlogSnapshot,
  ContentSnapshot,
  MutationResult,
  RepositoryMutation,
  ValidationReport,
} from './models'

export interface BlogRepository {
  readManifest(): Promise<BlogSnapshot>
  readContent(contentPath: string): Promise<ContentSnapshot>
  validate(): Promise<ValidationReport>
  apply(mutation: RepositoryMutation): Promise<MutationResult>
  assertNewContentPath?(contentPath: string): Promise<void>
}
