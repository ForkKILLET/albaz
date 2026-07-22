import z from 'zod'

export const MANIFEST_PATH = '@albaz/index.json'
export const MANIFEST_VERSION = 1

const RelativePosixPath = z.string().superRefine((value, ctx) => {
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

export const ManifestMediaType = z.enum(['text/markdown', 'text/html'])
export type ManifestMediaType = z.infer<typeof ManifestMediaType>

export const PostContentReference = z.object({
  path: RelativePosixPath,
  mediaType: ManifestMediaType,
}).passthrough()
export type PostContentReference = z.infer<typeof PostContentReference>

export const PostRoute = z.object({
  path: RelativePosixPath,
}).passthrough()
export type PostRoute = z.infer<typeof PostRoute>

const BlogInfo = z.object({
  title: z.string().min(1),
}).passthrough()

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

const LegacyPostMeta = z.object({
  file: RelativePosixPath,
  title: z.string(),
  summary: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  tags: z.array(z.string()),
})

const LegacyManifest = z.object({
  posts: z.array(LegacyPostMeta),
})

export interface ParseManifestOptions {
  legacyBlogTitle?: string
}

export interface ParsedManifest {
  sourceVersion: 'legacy' | 1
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

const getLegacyMediaType = (file: string): ManifestMediaType => {
  const fileLower = file.toLowerCase()
  if (fileLower.endsWith('.md')) return 'text/markdown'
  if (fileLower.endsWith('.html')) return 'text/html'
  throw new Error(`Unsupported legacy post media type: ${file}`)
}

export const parseManifest = (
  input: unknown,
  { legacyBlogTitle = 'My Albaz Blog' }: ParseManifestOptions = {},
): ParsedManifest => {
  if (
    typeof input === 'object'
    && input !== null
    && Object.hasOwn(input, 'version')
  ) {
    const inputVersion = Reflect.get(input, 'version') as unknown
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

  const legacyManifest = LegacyManifest.parse(input)
  return {
    sourceVersion: 'legacy',
    manifest: BlogManifest.parse({
      blog: {
        title: legacyBlogTitle,
      },
      posts: legacyManifest.posts.map(post => ({
        id: post.file,
        route: {
          path: post.file,
        },
        title: post.title,
        summary: post.summary,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        tags: post.tags,
        content: {
          path: post.file,
          mediaType: getLegacyMediaType(post.file),
        },
      })),
    }),
  }
}
