import z from 'zod'

export const ProjectDataConfig = z
  .object({
    endpoint: z.string().min(1).default('./data'),
    localDir: z.string().min(1).optional(),
  })
  .strict()
  .prefault({})
export type ProjectDataConfig = z.infer<typeof ProjectDataConfig>

export const ProjectConfig = z
  .object({
    data: ProjectDataConfig,
  })
  .strict()
  .prefault({})
export type ProjectConfig = z.infer<typeof ProjectConfig>

const LegacyProjectDevConfig = z
  .object({
    dataDir: z.string().min(1).optional(),
  })
  .strict()
  .prefault({})

const LegacyProjectBlogConfig = z
  .object({
    blogTitle: z.string().min(1).default('My Albaz Blog'),
    dataEndpoint: z.string().min(1).default('./data'),
  })
  .strict()
  .prefault({})

const LegacyProjectConfig = z
  .object({
    blog: LegacyProjectBlogConfig,
    dev: LegacyProjectDevConfig,
  })
  .strict()
  .prefault({})

export interface ResolvedProjectConfig extends ProjectConfig {
  /** Used only while reading an unversioned manifest with the deprecated config shape. */
  legacyBlogTitle?: string
}

export interface ParsedProjectConfig {
  config: ResolvedProjectConfig
  sourceFormat: 'current' | 'legacy'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && ! Array.isArray(value)

const forwardIssues = (
  issues: z.core.$ZodIssue[],
  context: z.RefinementCtx<unknown>,
) => {
  for (const issue of issues) context.addIssue({ ...issue })
}

export const ProjectConfigFile = z.unknown().transform((input, context): ParsedProjectConfig => {
  const hasCurrentKeys = isRecord(input) && Object.hasOwn(input, 'data')
  const hasLegacyKeys = isRecord(input) && (
    Object.hasOwn(input, 'blog') || Object.hasOwn(input, 'dev')
  )

  if (hasCurrentKeys && hasLegacyKeys) {
    context.addIssue({
      code: 'custom',
      message: 'cannot mix data with deprecated blog/dev project config fields',
    })
    return z.NEVER
  }

  if (hasLegacyKeys) {
    const result = LegacyProjectConfig.safeParse(input)
    if (! result.success) {
      forwardIssues(result.error.issues, context)
      return z.NEVER
    }

    return {
      sourceFormat: 'legacy',
      config: {
        data: {
          endpoint: result.data.blog.dataEndpoint,
          ...(result.data.dev.dataDir ? { localDir: result.data.dev.dataDir } : {}),
        },
        legacyBlogTitle: result.data.blog.blogTitle,
      },
    }
  }

  const result = ProjectConfig.safeParse(input)
  if (! result.success) {
    forwardIssues(result.error.issues, context)
    return z.NEVER
  }

  return {
    sourceFormat: 'current',
    config: result.data,
  }
})
