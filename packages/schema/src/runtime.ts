import z from 'zod'
import { ManifestRelativePath } from './manifest'

export const RUNTIME_CONFIG_PATH = '@albaz/runtime.json'
export const RUNTIME_CONFIG_VERSION = 1
export const TypstRenderMode = z.enum(['build', 'browser'])
export type TypstRenderMode = z.infer<typeof TypstRenderMode>
export const TypstConfig = z.strictObject({
  render: TypstRenderMode.default('build'),
  fonts: z.array(ManifestRelativePath).optional(),
})

export const RuntimeConfigV1 = z.object({
  version: z.literal(RUNTIME_CONFIG_VERSION),
  dataEndpoint: z.string().min(1),
  typst: TypstConfig.optional(),
})
export type RuntimeConfigV1 = z.infer<typeof RuntimeConfigV1>
