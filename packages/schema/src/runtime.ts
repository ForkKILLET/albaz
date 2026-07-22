import z from 'zod'

export const RUNTIME_CONFIG_PATH = '@albaz/runtime.json'
export const RUNTIME_CONFIG_VERSION = 1

export const RuntimeConfigV1 = z.object({
  version: z.literal(RUNTIME_CONFIG_VERSION),
  dataEndpoint: z.string().min(1),
  legacyBlogTitle: z.string().min(1).optional(),
})
export type RuntimeConfigV1 = z.infer<typeof RuntimeConfigV1>
