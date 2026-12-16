import z from 'zod'
import { BlogFavicon, BlogFooter, ContentDependencies, ContentDependency, ContentRevision, ManifestMediaType, ManifestRelativePath, TypstPackages } from './manifest'
import { TypstConfig } from './runtime'

const id = z.string().min(1)
const revision = { expectedManifestRevision: ContentRevision }
const commit = { commit: z.boolean().optional(), message: z.string().trim().min(1).optional() }

export const CommitVersions = z.array(z.strictObject({
  path: ManifestRelativePath, version: z.enum(['staged', 'worktree']),
}))
export type CommitVersions = z.infer<typeof CommitVersions>
export interface FileStaging {
  state: 'staged' | 'partial'
  revision?: string
  stagedPatch?: string
  unstagedPatch?: string
}
export const PreviewIgnoreRules = z.strictObject({ text: z.string() })
export interface IgnoreRulePreview {
  ignored: string[]
  included: string[]
  tracked: string[]
}
export const WriteRepositoryFile = PreviewIgnoreRules.extend({ expected: ContentRevision.nullable() })
export type WriteRepositoryFile = z.infer<typeof WriteRepositoryFile>
export interface RepositoryFile {
  path: string
  text: string
  revision: string | null
  branch: string | null
  commitRevision?: string
  staging?: FileStaging
  blocked?: string
}
export interface RepositoryFiles {
  paths: string[]
  directories: string[]
  drafts: string[]
}

export const AdminUpdateBlog = z.strictObject({
  ...revision, ...commit,
  versions: CommitVersions.optional(),
  expectedCommitRevision: ContentRevision.optional(),
  title: z.string().min(1).optional(),
  favicon: BlogFavicon.nullable().optional(),
  footer: BlogFooter.nullable().optional(),
})
export type AdminUpdateBlog = z.infer<typeof AdminUpdateBlog>

export interface BlogCommitPlan {
  revision: string
  branch: string | null
  settingsChanged: boolean
  faviconChanged: boolean
  faviconStaging?: FileStaging
  settingsStaging?: FileStaging
}

const newPost = {
  ...revision, ...commit,
  title: z.string(),
  summary: z.string(),
  tags: z.array(z.string()),
  routePath: ManifestRelativePath,
  dependencies: ContentDependencies.optional(),
  typstPackages: TypstPackages.optional(),
  createdAt: z.iso.datetime({ offset: true }).optional(),
}
export const AdminCreatePost = z.strictObject({
  ...newPost,
  content: z.strictObject({ path: ManifestRelativePath, mediaType: ManifestMediaType, text: z.string() }),
})
export type AdminCreatePost = z.infer<typeof AdminCreatePost>

export const AdminImportPost = z.strictObject({
  ...newPost,
  contentPath: ManifestRelativePath,
  expectedContentRevision: ContentRevision,
})
export type AdminImportPost = z.infer<typeof AdminImportPost>

export const AdminTypstPreview = z.strictObject({ path: ManifestRelativePath, text: z.string() })
export const AdminScanDependencies = AdminTypstPreview.extend({ mediaType: ManifestMediaType })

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
    dependencies: ContentDependencies.optional(),
    typstPackages: TypstPackages.optional(),
    content: z.strictObject({ text: z.string(), mediaType: ManifestMediaType.optional() }).optional(),
  }),
})
export type AdminUpdatePost = z.infer<typeof AdminUpdatePost>

export const AdminRemovePost = z.strictObject({ ...revision, ...commit })
export type AdminRemovePost = z.infer<typeof AdminRemovePost>
export const AdminSyncContent = z.strictObject({ ...revision, ...commit, ids: z.array(id).optional(), contentRevisions: z.record(id, ContentRevision).optional() })
export type AdminSyncContent = z.infer<typeof AdminSyncContent>
export const AdminPlanMove = z.strictObject({ destinationPath: ManifestRelativePath })
export type AdminPlanMove = z.infer<typeof AdminPlanMove>
export const AdminMoveContent = z.strictObject({
  ...commit,
  destinationPath: ManifestRelativePath,
  manifestRevision: ContentRevision,
  contentRevisions: z.record(ManifestRelativePath, ContentRevision),
})
export type AdminMoveContent = z.infer<typeof AdminMoveContent>

export const AdminCommit = z.strictObject({
  expectedRevision: ContentRevision,
  versions: CommitVersions.optional(),
  message: commit.message,
})
export type AdminCommit = z.infer<typeof AdminCommit>

export const CommitScope = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('all') }),
  z.strictObject({ type: z.literal('blog'), favicon: BlogFavicon.or(z.literal('')).optional() }),
  z.strictObject({ type: z.literal('post'), id }),
  z.strictObject({ type: z.literal('repository'), path: ManifestRelativePath }),
  z.strictObject({ type: z.literal('workspace-file'), path: ManifestRelativePath }),
  z.strictObject({ type: z.literal('asset'), path: ContentDependency.shape.path, post: id.optional() }),
])
export type CommitScope = z.infer<typeof CommitScope>

export const AdminReword = z.strictObject({
  branch: z.string().min(1),
  head: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  message: z.string().trim().min(1).max(32_768).refine(message => ! message.includes('\0')).optional(),
})
export type AdminReword = z.infer<typeof AdminReword>

const deploymentSite = z.url({ protocol: /^https?$/ }).optional()
export const DeploymentSettings = z.union([
  z.strictObject({ site: deploymentSite }),
  z.strictObject({ using: z.literal('git'), site: deploymentSite, remote: z.string().trim().min(1).optional(), branch: z.string().trim().min(1).optional() }),
])
export type DeploymentSettings = z.infer<typeof DeploymentSettings>

export const DataMode = z.enum(['static', 'direct', 'proxy'])
export type DataMode = z.infer<typeof DataMode>
export const ProjectDataConfig = z.strictObject({
  endpoint: z.string().min(1).default('./data'), localDir: z.string().min(1).optional(),
  dev: DataMode.optional(),
  preview: DataMode.optional(),
  build: z.enum(['local', 'remote']).optional(),
}).refine(data => data.build !== 'local' || !! data.localDir, {
  path: ['localDir'], message: 'data.build: local requires data.localDir',
})
export type ProjectDataConfig = z.infer<typeof ProjectDataConfig>
export const ProjectGitConfig = z.strictObject({ autoCommit: z.boolean().optional() })
export const ProjectConfig = z.strictObject({
  data: ProjectDataConfig.prefault({}), deployment: DeploymentSettings.optional(), git: ProjectGitConfig.optional(), typst: TypstConfig.optional(),
  drafts: z.strictObject({ directory: z.string().trim().min(1) }).optional(),
}).prefault({})
export type ProjectConfig = z.infer<typeof ProjectConfig>

export const AdminUpdateProject = z.strictObject({
  expectedRevision: ContentRevision.nullable(),
  data: ProjectDataConfig.optional(),
  deployment: DeploymentSettings.nullable().optional(),
  git: ProjectGitConfig.optional(),
  typst: TypstConfig.optional(),
})
export type AdminUpdateProject = z.infer<typeof AdminUpdateProject>

export interface AdminProjectSettings {
  config: ProjectConfig
  revision: string | null
  writable: boolean
  target?: { remote: string, branch: string }
}

export const AdminPublish = z.strictObject({
  expected: z.strictObject({
    target: z.string(),
    revision: z.string(),
    remoteRevision: z.string().nullable(),
    sourceBranch: z.string(),
    settingsRevision: z.string().optional(),
  }),
})
export type AdminPublish = z.input<typeof AdminPublish>

export interface AdminCapabilities {
  workspaceId: string
  serverVersion?: string
  cliVersion?: string
  autoCommit: boolean
  git: boolean
  deployment: boolean
  deploymentUrl?: string
  projectSettings?: boolean
  typstFonts?: string[]
  typstPackageEndpoint?: string
  publish: boolean
}

export interface AdminApiError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}
