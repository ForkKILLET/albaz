import z from 'zod'

export const ProjectDataConfig = z
  .object({
    endpoint: z.string().min(1).default('./data'),
    localDir: z.string().min(1).optional(),
  })
  .strict()
  .prefault({})
export type ProjectDataConfig = z.infer<typeof ProjectDataConfig>

const deploymentSite = z.url({ protocol: /^https?$/ }).optional()
export const ProjectDeploymentConfig = z.union([
  z.object({ site: deploymentSite }).strict(),
  z.object({
    using: z.literal('git'),
    site: deploymentSite,
    remote: z.string().trim().min(1).optional(),
    branch: z.string().trim().min(1).optional(),
  }).strict(),
])

export const ProjectConfig = z
  .object({
    data: ProjectDataConfig,
    deployment: ProjectDeploymentConfig.optional(),
    git: z.object({ autoCommit: z.boolean().optional() }).strict().optional(),
  })
  .strict()
  .prefault({})
export type ProjectConfig = z.infer<typeof ProjectConfig>
