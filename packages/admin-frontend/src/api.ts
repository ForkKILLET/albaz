import type { BlogSnapshot, ContentStatusReport, DeploymentReport, MutationResult, PendingVersionCommit, PostSnapshot, PostVersionCommit, PostVersionComparison, RemoteVersionHead, RemovePostResult, VersionCommit, VersionCommitResult } from '@albaz/admin-core/models'
import type { AdminApiError, AdminCapabilities, AdminCommit, AdminCreatePost, AdminRemovePost, AdminUpdatePost } from '@albaz/schema'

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

export const createAdminClient = (token: string, request: typeof fetch = fetch) => {
  const json = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const response = await request('/api/v1' + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (! response.ok) {
      const document: AdminApiError = await response.json()
      throw new ApiError(response.status, document.error)
    }
    return response.json() as Promise<T>
  }
  const postPath = (id: string) => '/posts/' + encodeURIComponent(id)
  return {
    capabilities: () => json<AdminCapabilities>('/capabilities'),
    snapshot: () => json<BlogSnapshot>('/snapshot'),
    status: () => json<ContentStatusReport>('/status'),
    deployment: () => json<DeploymentReport>('/deployment'),
    gitLog: () => json<{ commits: VersionCommit[] }>('/git/log'),
    remoteHead: () => json<RemoteVersionHead | null>('/git/remote-head'),
    pendingCommit: () => json<PendingVersionCommit>('/git/commit/plan'),
    commitPending: (body: AdminCommit) => json<VersionCommitResult>('/git/commit', 'POST', body),
    postLog: (id: string) => json<{ commits: PostVersionCommit[] }>(postPath(id) + '/log'),
    postDiff: (id: string, ref: string) => json<PostVersionComparison>(postPath(id) + '/diff?' + new URLSearchParams({ ref })),
    post: (id: string) => json<PostSnapshot>(postPath(id)),
    createPost: (body: AdminCreatePost) => json<MutationResult & { id: string }>('/posts', 'POST', body),
    updatePost: (id: string, body: AdminUpdatePost) => json<MutationResult>(postPath(id), 'PATCH', body),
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
