import z from 'zod'

export const MANIFEST_PATH = '@albaz/index.json'
export const MANIFEST_VERSION = 1

export const ManifestRelativePath = z.string().superRefine((value, ctx) => {
  const segments = value.split('/')
  const hasUnsafeSegment = segments.some(segment => (
    ! segment || segment === '.' || segment === '..'
  ))

  if (
    ! value
    || value.startsWith('/')
    || value.endsWith('/')
    || value.includes('\\')
    || value.includes('?')
    || value.includes('#')
    || /\p{Cc}/u.test(value)
    || hasUnsafeSegment
  ) {
    ctx.addIssue({
      code: 'custom',
      message: 'must be a safe relative POSIX path',
    })
  }
})

export const ManifestMediaType = z.enum(['text/markdown', 'text/html', 'text/typst'])
export type ManifestMediaType = z.infer<typeof ManifestMediaType>

export const contentExtension = { 'text/markdown': '.md', 'text/html': '.html', 'text/typst': '.typ' } as const satisfies Record<ManifestMediaType, string>
export const TYPST_ARTIFACT_DIR = '@albaz/typst'
export const typstArtifactPath = (contentPath: string) => `${TYPST_ARTIFACT_DIR}/${contentPath}.json`
export const ContentRevision = z.string().regex(/^sha256:[a-f0-9]{64}$/)
export const TypstArtifact = z.object({ html: z.string(), revision: ContentRevision })
export const TypstPackage = z.string().regex(/^@preview\/[a-zA-Z0-9_-]+:\d+\.\d+\.\d+$/)
export const TypstPackages = z.array(TypstPackage).refine(
  entries => new Set(entries).size === entries.length, 'Typst packages must be unique',
)
export type ContentRevision = z.infer<typeof ContentRevision>

const publicFilePath = ManifestRelativePath.refine(file => ! file.split('/').some(segment => segment.startsWith('.') || segment === '@albaz'), 'must reference a public data file')

export const ContentDependency = z.strictObject({
  path: publicFilePath,
  source: z.enum(['auto', 'manual']),
})
export type ContentDependency = z.infer<typeof ContentDependency>
export const ContentDependencies = z.array(ContentDependency).refine(
  entries => new Set(entries.map(entry => entry.path)).size === entries.length, 'dependency paths must be unique',
)

export const PostContentReference = z.object({
  path: ManifestRelativePath,
  mediaType: ManifestMediaType,
  revision: ContentRevision.optional(),
  dependencies: ContentDependencies.optional(),
  typst: z.object({ packages: TypstPackages.optional() }).passthrough().optional(),
}).passthrough().refine(content => ! content.dependencies?.some(dependency => dependency.path === content.path), {
  path: ['dependencies'], message: 'dependencies must not include the main content file',
})
export type PostContentReference = z.infer<typeof PostContentReference>

export const PostRoute = z.object({
  path: ManifestRelativePath,
}).passthrough()
export type PostRoute = z.infer<typeof PostRoute>

export const BlogFooter = z.object({
  html: z.string(),
}).passthrough()
export type BlogFooter = z.infer<typeof BlogFooter>

const httpUrl = z.url({ protocol: /^https?$/ })

export const BlogFavicon = z.string().refine(value => {
  if (value !== value.trim() || /[\\\p{Cc}]/u.test(value)) return false
  if (/^https?:\/\//i.test(value)) return httpUrl.safeParse(value).success
  return ! /^[a-z][a-z\d+.-]*:/i.test(value) && publicFilePath.safeParse(value.replace(/^\//, '')).success
}, 'must be a public data path, site-root path or HTTP(S) URL')

export const BlogInfo = z.object({
  title: z.string().min(1),
  favicon: BlogFavicon.optional(),
  footer: BlogFooter.optional(),
}).passthrough()
export type BlogInfo = z.infer<typeof BlogInfo>

export const ManifestPostV1 = z.object({
  id: z.string().min(1),
  route: PostRoute,
  title: z.string(),
  summary: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  tags: z.array(z.string()),
  content: PostContentReference,
}).passthrough()
export type ManifestPostV1 = z.infer<typeof ManifestPostV1>

interface DuplicatePostField {
  field: 'id' | 'route.path' | 'content.path'
  index: number
  path: ['id'] | ['route', 'path'] | ['content', 'path']
  value: string
}

const findDuplicatePostFields = (
  posts: readonly Pick<z.infer<typeof ManifestPostV1>, 'id' | 'route' | 'content'>[],
): DuplicatePostField[] => {
  const duplicates: DuplicatePostField[] = []

  for (const field of ['id', 'route.path', 'content.path'] as const) {
    const seen = new Set<string>()
    posts.forEach((post, index) => {
      const value = field === 'id'
        ? post.id
        : field === 'route.path'
          ? post.route.path
          : post.content.path
      const path: DuplicatePostField['path'] = field === 'id'
        ? ['id']
        : field === 'route.path'
          ? ['route', 'path']
          : ['content', 'path']
      if (seen.has(value)) {
        duplicates.push({ field, index, path, value })
      }
      seen.add(value)
    })
  }

  return duplicates
}

export const ManifestV1 = z
  .object({
    version: z.literal(MANIFEST_VERSION),
    blog: BlogInfo,
    posts: z.array(ManifestPostV1),
  })
  .passthrough()
  .superRefine((manifest, ctx) => {
    for (const duplicate of findDuplicatePostFields(manifest.posts)) {
      ctx.addIssue({
        code: 'custom',
        message: `duplicate post ${duplicate.field}: ${duplicate.value}`,
        path: ['posts', duplicate.index, ...duplicate.path],
      })
    }
  })
export type ManifestV1 = z.infer<typeof ManifestV1>

export const PostMeta = z.object({
  id: z.string().min(1),
  route: PostRoute,
  title: z.string(),
  summary: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
  tags: z.array(z.string()),
  content: PostContentReference,
}).passthrough()
export type PostMeta = z.infer<typeof PostMeta>

export const BlogManifest = z
  .object({
    blog: BlogInfo,
    posts: z.array(PostMeta),
  })
  .passthrough()
  .superRefine((manifest, ctx) => {
    for (const duplicate of findDuplicatePostFields(manifest.posts)) {
      ctx.addIssue({
        code: 'custom',
        message: `duplicate post ${duplicate.field}: ${duplicate.value}`,
        path: ['posts', duplicate.index, ...duplicate.path],
      })
    }
  })
export type BlogManifest = z.infer<typeof BlogManifest>

export interface ParsedManifest {
  sourceVersion: 1
  manifest: BlogManifest
}

export class UnsupportedManifestVersionError extends Error {
  override name = 'UnsupportedManifestVersionError'
  readonly version: unknown

  constructor(version: unknown) {
    super(`Unsupported manifest version: ${String(version)}`)
    this.version = version
  }
}

export const parseManifest = (input: unknown): ParsedManifest => {
  const inputVersion = typeof input === 'object' && input !== null
    ? Reflect.get(input, 'version') as unknown
    : undefined
  if (inputVersion !== MANIFEST_VERSION) {
    throw new UnsupportedManifestVersionError(inputVersion)
  }

  const manifest = ManifestV1.parse(input)
  const { version: _version, ...normalizedManifest } = manifest
  return {
    sourceVersion: MANIFEST_VERSION,
    manifest: BlogManifest.parse({
      ...normalizedManifest,
      posts: manifest.posts.map(post => ({
        ...post,
        createdAt: new Date(post.createdAt),
        updatedAt: new Date(post.updatedAt),
      })),
    }),
  }
}
