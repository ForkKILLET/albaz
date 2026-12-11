import z from 'zod'
import { BlogFooter, ContentRevision, ManifestMediaType, ManifestRelativePath } from './manifest'

const id = z.string().min(1)
const revision = { expectedManifestRevision: ContentRevision }
const commit = { commit: z.boolean().optional(), message: z.string().trim().min(1).optional() }

export const AdminUpdateBlog = z.strictObject({
  ...revision, ...commit,
  title: z.string().min(1).optional(),
  footer: BlogFooter.nullable().optional(),
})

export const AdminCreatePost = z.strictObject({
  ...revision, ...commit,
  title: z.string(),
  summary: z.string(),
  tags: z.array(z.string()),
  routePath: ManifestRelativePath,
  content: z.strictObject({ path: ManifestRelativePath, mediaType: ManifestMediaType, text: z.string() }),
  createdAt: z.iso.datetime({ offset: true }).optional(),
})

export const AdminUpdatePost = z.strictObject({
  ...commit,
  expected: z.strictObject({
    manifestRevision: ContentRevision,
    contentRevision: ContentRevision.optional(),
  }),
  patch: z.strictObject({
    title: z.string().optional(),
    summary: z.string().optional(),
    tags: z.array(z.string()).optional(),
    routePath: ManifestRelativePath.optional(),
    content: z.strictObject({ text: z.string(), mediaType: ManifestMediaType.optional() }).optional(),
  }),
})

export const AdminRemovePost = z.strictObject({ ...revision, ...commit })
export const AdminSyncContent = z.strictObject({ ...revision, ...commit, ids: z.array(id).optional() })
export const AdminPlanMove = z.strictObject({ destinationPath: ManifestRelativePath })
export const AdminMoveContent = z.strictObject({
  ...commit,
  destinationPath: ManifestRelativePath,
  manifestRevision: ContentRevision,
  contentRevisions: z.record(ManifestRelativePath, ContentRevision),
})

export const AdminPublish = z.strictObject({
  expected: z.strictObject({
    target: z.string(),
    revision: z.string(),
    remoteRevision: z.string().nullable(),
    sourceBranch: z.string(),
  }),
  wait: z.boolean().optional(),
  timeout: z.number().int().min(1).max(300).default(60),
})

export interface AdminCapabilities {
  autoCommit: boolean
  git: boolean
  deployment: boolean
  publish: boolean
}

export interface AdminApiError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}
