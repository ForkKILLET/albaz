import z from 'zod'
import { ContentDependencies, ContentRevision, ManifestMediaType, ManifestRelativePath, TypstPackages, type ManifestPostV1 } from './manifest'

export const DraftKey = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('new') }),
  z.strictObject({ kind: z.literal('post'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('import'), path: ManifestRelativePath }),
])
export type DraftKey = z.infer<typeof DraftKey>

export const draftKey = (id?: string, importPath?: string): DraftKey =>
  importPath !== undefined ? { kind: 'import', path: importPath } : id === undefined ? { kind: 'new' } : { kind: 'post', id }
export const draftKeyName = (key: DraftKey): string =>
  key.kind === 'post' ? `post.${key.id}` : key.kind === 'import' ? `import.${key.path}` : 'new'

// Incomplete paths and titles are valid in a draft, not in a saved post.
const DraftMetadata = z.strictObject({
  title: z.string(),
  summary: z.string(),
  tags: z.array(z.string()),
  routePath: z.string(),
  contentPath: z.string(),
  mediaType: ManifestMediaType,
  dependencies: ContentDependencies.optional(),
  typstPackages: TypstPackages.optional(),
})
export const ArticleDraft = z.strictObject({
  draft: DraftMetadata.extend({ text: z.string() }),
  tag: z.string(),
  contentPathEdited: z.boolean(),
  base: z.strictObject({ metadata: DraftMetadata, contentRevision: ContentRevision }).optional(),
  createdAt: z.iso.datetime({ offset: true }).optional(),
})
export type ArticleDraft = z.infer<typeof ArticleDraft>

export const DraftRecord = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  revision: z.uuid(),
  key: DraftKey,
  value: ArticleDraft,
})
export type DraftRecord = z.infer<typeof DraftRecord>
export const DraftWrite = z.strictObject({ expected: z.uuid().nullable(), value: ArticleDraft.nullable() })
export type DraftWrite = z.infer<typeof DraftWrite>

export const TextDraft = z.strictObject({ text: z.string(), base: ContentRevision.nullable() })
export const TextDraftRecord = DraftRecord.extend({ key: ManifestRelativePath, value: TextDraft })
export type TextDraftRecord = z.infer<typeof TextDraftRecord>
export const TextDraftWrite = DraftWrite.extend({ value: TextDraft.nullable() })
export type TextDraftWrite = z.infer<typeof TextDraftWrite>

export const metadataForDraft = (post: ManifestPostV1): z.infer<typeof DraftMetadata> => ({
  title: post.title, summary: post.summary, tags: [...post.tags], routePath: post.route.path,
  contentPath: post.content.path, mediaType: post.content.mediaType,
  ...(post.content.dependencies?.length ? { dependencies: post.content.dependencies } : {}),
  ...(post.content.typst?.packages?.length ? { typstPackages: post.content.typst.packages } : {}),
})
