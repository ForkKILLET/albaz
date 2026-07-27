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
