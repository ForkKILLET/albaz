import { ManifestRelativePath } from '@albaz/schema'

export const relativePathIssue = (value: string): string | undefined => {
  const result = ManifestRelativePath.safeParse(value)
  return result.success ? undefined : result.error.issues[0]?.message
}
