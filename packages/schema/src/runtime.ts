import z from 'zod'
import { ManifestRelativePath } from './manifest'

export const RUNTIME_CONFIG_PATH = '@albaz/runtime.json'
export const RUNTIME_CONFIG_VERSION = 1
export const TypstRenderMode = z.enum(['build', 'browser'])
export type TypstRenderMode = z.infer<typeof TypstRenderMode>
export const DEFAULT_TYPST_PACKAGE_ENDPOINT = 'https://packages.typst.org/'
export const TypstPackageEndpoint = z.string().refine(value => {
  if (! value || /[\\?#\s\p{Cc}]/u.test(value) || value.startsWith('//')) return false
  if (! /^[a-z][a-z\d+.-]*:/i.test(value)) return true
  return /^https?:\/\/[^/@]+(?:\/|$)/i.test(value) && z.url().safeParse(value).success
}, 'must be a site path or HTTP(S) package base URL')
export const TypstConfig = z.strictObject({
  render: TypstRenderMode.default('build'),
  fonts: z.array(ManifestRelativePath).optional(),
  packages: z.strictObject({ endpoint: TypstPackageEndpoint }).optional(),
})

export const RuntimeConfigV1 = z.object({
  version: z.literal(RUNTIME_CONFIG_VERSION),
  dataEndpoint: z.string().min(1),
  typst: TypstConfig.optional(),
})
export type RuntimeConfigV1 = z.infer<typeof RuntimeConfigV1>
