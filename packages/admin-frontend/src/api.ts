import type {
  BlogSnapshot, CommitChanges, CommitRewordPlan, CommitRewordResult, ContentMovePlan, ContentMoveResult, ContentSnapshot, ContentStatusReport, ContentSyncResult, DependencyDeploymentReport, DeploymentReport, ImportableFile, MutationResult, PendingVersionCommit,
  PostSnapshot, PostVersionCommit, PostVersionComparison, RemoteVersionHead, RemovePostResult,
  PublicationConfirmation, PublicationPreview, PublicationResult, ValidationReport, VersionCommit, VersionCommitResult,
} from '@albaz/admin-core/models'
import type { AdminApiError, AdminCapabilities, AdminCommit, AdminCreatePost, AdminImportPost, AdminMoveContent, AdminProjectSettings, AdminPublish, AdminRemovePost, AdminReword, AdminSyncContent, AdminUpdateBlog, AdminUpdateProject, AdminUpdatePost, ManifestMediaType } from '@albaz/schema'
import type { CommitScope, BlogCommitPlan, DraftKey, DraftRecord, DraftWrite } from '@albaz/schema'
import type { IgnoreRulePreview, RepositoryFiles, RepositoryFile, WriteRepositoryFile, TextDraftRecord, TextDraftWrite } from '@albaz/schema'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(status: number, document: AdminApiError['error']) {
    super(document.message)
    this.status = status
    this.code = document.code
    this.details = document.details
  }
}

export const createAdminClient = (token: string | (() => string), request: typeof fetch = fetch) => {
  const authorization = () => `Bearer ${typeof token === 'function' ? token() : token}`
  const apiRequest = (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) => request('/api/v1' + path, {
    method,
    headers: {
      Authorization: authorization(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  const json = async <T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> => {
    const response = await apiRequest(path, method, body, signal)
    if (! response.ok) {
      const document: AdminApiError = await response.json()
      throw new ApiError(response.status, document.error)
    }
    return response.json() as Promise<T>
  }
  // These read-only views reuse their last query result for this admin session.
  // Keep in-flight requests (and failures) too, so navigating never silently retries.
  const reads = new Map<string, Promise<unknown>>()
  const pendingPostCountPath = '/publish/pending-count'
  const cachedGet = <T>(path: string, refresh = false): Promise<T> => {
    if (! refresh) {
      const cached = reads.get(path)
      if (cached) return cached as Promise<T>
    }
    const result = json<T>(path)
    reads.set(path, result)
    return result
  }
  const postPath = (id: string) => '/posts/' + encodeURIComponent(id)
  const diffPath = (id: string) => postPath(id) + '/diff?'
  const dependencyDeploymentPath = (id: string) => postPath(id) + '/dependencies/deployment'
  const commitScope = (scope: CommitScope) => '?' + new URLSearchParams(scope)
  const history = <T extends VersionCommit>(path: string, cursor?: string) =>
    cachedGet<{ commits: T[], nextCursor: string | null }>(cursor ? `${path}?${new URLSearchParams({ cursor })}` : path)
  const clearHistory = (path: string) => {
    for (const key of reads.keys()) if (key === path || key.startsWith(path + '?')) reads.delete(key)
  }
  const gitLog = (refresh?: boolean, cursor?: string) => {
    if (refresh) clearHistory('/git/log')
    return history<VersionCommit>('/git/log', cursor)
  }
  const fileLog = (path: string, refresh?: boolean, cursor?: string) => {
    if (refresh) clearHistory('/git/file/log')
    const query = new URLSearchParams({ path })
    if (cursor) query.set('cursor', cursor)
    return cachedGet<{ commits: VersionCommit[], nextCursor: string | null }>('/git/file/log?' + query)
  }
  const postLog = (id: string, refresh?: boolean, cursor?: string) => {
    const path = postPath(id) + '/log'
    if (refresh) {
      clearHistory(path)
      for (const key of reads.keys()) if (key.startsWith(diffPath(id))) reads.delete(key)
    }
    return history<PostVersionCommit>(path, cursor)
  }
  const refreshCommittedHistory = (result?: VersionCommitResult, postId?: string) => {
    if (result?.state !== 'committed') return
    clearHistory('/git/file/log')
    reads.delete(pendingPostCountPath)
    for (const key of reads.keys()) {
      if (/^\/posts\/[^/]+\/(?:log(?:$|\?)|diff\?)/.test(key)) reads.delete(key)
    }
    // Refresh local history now. A failed query stays in the cache for the history view to report.
    void gitLog(true).catch(() => {})
    if (postId) void postLog(postId).catch(() => {})
  }
  const invalidateDeployment = () => {
    for (const key of reads.keys()) {
      if (key === '/deployment' || /^\/posts\/[^/]+\/(?:diff|dependencies\/deployment)$/.test(key)) reads.delete(key)
    }
  }
  return {
    sessionInfo: () => json<{ scope: string | null }>('/session'),
    rememberSession: () => json<{ token: string, expiresAt: number }>('/session', 'POST'),
    revokeSession: () => json<{ revoked: boolean }>('/session', 'DELETE'),
    capabilities: () => json<AdminCapabilities>('/capabilities'),
    snapshot: () => json<BlogSnapshot>('/snapshot'),
    draftKeys: () => json<DraftKey[]>('/drafts'),
    readDraft: (key: DraftKey) => json<DraftRecord | null>('/draft?' + new URLSearchParams(key)),
    writeDraft: (key: DraftKey, body: DraftWrite) => json<DraftRecord | null>('/draft?' + new URLSearchParams(key), 'PUT', body),
    previewTypst: (path: string, text: string, signal: AbortSignal) => json<{ html: string, dependencies: string[] }>('/preview/typst', 'POST', { path, text }, signal),
    scanDependencies: (path: string, mediaType: ManifestMediaType, text: string, signal: AbortSignal) =>
      json<{ paths: string[], packages?: string[] }>('/dependencies/scan', 'POST', { path, mediaType, text }, signal),
    previewTypstSvg: async (path: string, text: string, fonts?: string[], packageEndpoint?: string, packages?: string[]) => {
      const { compileTypstInBrowser } = await import('@albaz/frontend-shared/typst')
      return compileTypstInBrowser(path, '/api/v1/preview/typst-resource', fonts, { text, authorization: authorization() }, undefined, { packageEndpoint, packages })
    },
    previewImage: async (path: string, signal: AbortSignal, purpose?: 'favicon') => {
      const query = new URLSearchParams({ path })
      if (purpose) query.set('purpose', purpose)
      const response = await apiRequest('/preview/image?' + query, 'GET', undefined, signal)
      return response.ok ? response.blob() : undefined
    },
    status: () => json<ContentStatusReport>('/status'),
    validate: () => json<ValidationReport>('/validate'),
    sync: (body: AdminSyncContent) => json<ContentSyncResult>('/sync', 'POST', body),
    blogCommitPlan: (favicon: string, signal: AbortSignal) =>
      json<BlogCommitPlan>('/git/commit/plan' + commitScope({ type: 'blog', favicon }), 'GET', undefined, signal),
    updateBlog: async (body: AdminUpdateBlog) => {
      const result = await json<MutationResult>('/blog', 'PATCH', body)
      refreshCommittedHistory(result.gitCommit)
      invalidateDeployment()
      return result
    },
    deployment: (refresh?: boolean) => cachedGet<DeploymentReport>('/deployment', refresh),
    projectSettings: () => json<AdminProjectSettings>('/settings'),
    updateProjectSettings: async (body: AdminUpdateProject) => {
      const result = await json<AdminProjectSettings>('/settings', 'PATCH', body)
      reads.delete('/git/remote-head')
      reads.delete(pendingPostCountPath)
      invalidateDeployment()
      return result
    },
    gitLog,
    fileLog,
    fileVersion: (path: string, hash: string) =>
      cachedGet<{ text: string | null, patch: string }>('/git/file/version?' + new URLSearchParams({ path, hash })),
    commitChanges: (hash: string) => cachedGet<CommitChanges>('/git/commit/changes?' + new URLSearchParams({ hash })),
    commitPatch: (hash: string, file: string) => cachedGet<{ patch: string }>('/git/commit/changes?' + new URLSearchParams({ hash, file })),
    workspacePatch: (file: string) => json<{ patch: string }>('/git/workspace/patch?' + new URLSearchParams({ file })),
    repositoryFiles: () => json<RepositoryFiles>('/git/files'),
    previewIgnoreRules: (path: string, text: string) =>
      json<IgnoreRulePreview>('/git/file/preview?' + new URLSearchParams({ path }), 'POST', { text }),
    repositoryFile: (path: string) => json<RepositoryFile>('/git/file?' + new URLSearchParams({ path })),
    saveRepositoryFile: (path: string, input: WriteRepositoryFile) =>
      json<RepositoryFile>('/git/file?' + new URLSearchParams({ path }), 'PUT', input),
    fileDraft: (path: string) => json<TextDraftRecord | null>('/git/file/draft?' + new URLSearchParams({ path })),
    writeFileDraft: (path: string, input: TextDraftWrite) =>
      json<TextDraftRecord | null>('/git/file/draft?' + new URLSearchParams({ path }), 'PUT', input),
    planReword: (hash: string) => json<CommitRewordPlan>('/git/commit/reword?' + new URLSearchParams({ hash })),
    reword: async (hash: string, body: AdminReword) => {
      const result = await json<CommitRewordResult>('/git/commit/reword?' + new URLSearchParams({ hash }), 'POST', body)
      if (result.state === 'rewritten') {
        clearHistory('/git/file/log')
        clearHistory('/git/log')
        clearHistory('/git/commit/changes')
        reads.delete(pendingPostCountPath)
        reads.delete('/git/remote-head')
        for (const key of reads.keys()) if (/^\/posts\/[^/]+\/(?:log(?:$|\?)|diff\?)/.test(key)) reads.delete(key)
        invalidateDeployment()
      }
      return result
    },
    remoteHead: (refresh?: boolean) => cachedGet<RemoteVersionHead | null>('/git/remote-head', refresh),
    pendingCommit: (post?: string) => json<PendingVersionCommit>('/git/commit/plan' + commitScope(post ? { type: 'post', id: post } : { type: 'all' })),
    commitPending: async (scope: CommitScope, body: AdminCommit) => {
      const result = await json<VersionCommitResult>('/git/commit' + commitScope(scope), 'POST', body)
      refreshCommittedHistory(result, scope.type === 'post' ? scope.id : scope.type === 'asset' ? scope.post : undefined)
      return result
    },
    planPublish: (post?: string) => json<PublicationPreview>(post === undefined ? '/publish/plan' : '/publish/plan?' + new URLSearchParams({ post }), 'POST'),
    pendingPostCount: (refresh?: boolean) => cachedGet<{ count: number | null }>(pendingPostCountPath, refresh),
    publish: async (body: AdminPublish) => {
      const result = await json<PublicationResult>('/publish', 'POST', body)
      reads.delete('/git/remote-head')
      reads.delete(pendingPostCountPath)
      invalidateDeployment()
      return result
    },
    checkPublication: async (revision: string, wait = false) => {
      const query = new URLSearchParams({ revision, ...(wait ? { wait: 'true' } : {}) })
      const result = await json<PublicationConfirmation>('/publish/deployment?' + query)
      invalidateDeployment()
      return result
    },
    postLog,
    postDiff: (id: string, ref: string) => cachedGet<PostVersionComparison>(diffPath(id) + new URLSearchParams({ ref })),
    deployedPostDiff: (id: string, refresh?: boolean) => cachedGet<PostVersionComparison>(postPath(id) + '/diff', refresh),
    dependencyDeployment: (id: string, refresh?: boolean) => cachedGet<DependencyDeploymentReport & { paths: string[] }>(dependencyDeploymentPath(id), refresh),
    post: (id: string) => json<PostSnapshot>(postPath(id)),
    importableFiles: (includeIgnored: boolean, signal: AbortSignal) =>
      json<Array<ImportableFile & { gitIgnored?: boolean }>>(includeIgnored ? '/imports?includeIgnored=true' : '/imports', 'GET', undefined, signal),
    previewImport: (path: string) => json<ImportableFile & ContentSnapshot & { manifestRevision: string }>('/imports?' + new URLSearchParams({ path })),
    importPost: async (body: AdminImportPost) => {
      const result = await json<MutationResult & { id: string }>('/imports', 'POST', body)
      refreshCommittedHistory(result.gitCommit, result.id)
      return result
    },
    createPost: async (body: AdminCreatePost) => {
      const result = await json<MutationResult & { id: string }>('/posts', 'POST', body)
      refreshCommittedHistory(result.gitCommit, result.id)
      return result
    },
    updatePost: async (id: string, body: AdminUpdatePost) => {
      const result = await json<MutationResult>(postPath(id), 'PATCH', body)
      if (body.patch.dependencies) reads.delete(dependencyDeploymentPath(id))
      refreshCommittedHistory(result.gitCommit, id)
      return result
    },
    planMove: (id: string, destinationPath: string) => json<ContentMovePlan>(postPath(id) + '/move/plan', 'POST', { destinationPath }),
    moveContent: (id: string, body: AdminMoveContent) => json<ContentMoveResult>(postPath(id) + '/move', 'POST', body),
    removePost: (id: string, body: AdminRemovePost) => json<RemovePostResult>(postPath(id), 'DELETE', body),
  }
}

export type AdminClient = ReturnType<typeof createAdminClient>
export const errorMessage = (error: unknown) => {
  if (error instanceof ApiError && Array.isArray(error.details?.issues)) {
    const issues = error.details.issues.map(issue => {
      if (typeof issue !== 'object' || issue === null || ! ('message' in issue)) return String(issue)
      return ('path' in issue && issue.path ? String(issue.path) + ': ' : '') + String(issue.message)
    })
    return [error.message, ...issues].join('\n')
  }
  return error instanceof Error ? error.message : String(error)
}
