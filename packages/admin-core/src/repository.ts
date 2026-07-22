import type { BlogSnapshot, ContentSnapshot, ValidationReport } from './models'

export interface BlogRepository {
  readManifest(): Promise<BlogSnapshot>
  readContent(contentPath: string): Promise<ContentSnapshot>
  validate(): Promise<ValidationReport>
}
