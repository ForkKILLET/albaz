import type { AdminCreatePost, AdminUpdatePost, ContentDependency, ManifestMediaType } from '@albaz/schema'
import type { PostSnapshot } from '@albaz/admin-core/models'

export interface PostDraft {
  title: string
  summary: string
  tags: string[]
  routePath: string
  contentPath: string
  mediaType: ManifestMediaType
  text: string
  dependencies?: ContentDependency[]
}

export const emptyDraft = (): PostDraft => ({
  title: '', summary: '', tags: [], routePath: '', contentPath: '', mediaType: 'text/markdown', text: '',
})

export const postDraft = (snapshot: Pick<PostSnapshot, 'post' | 'content'>): PostDraft => ({
  title: snapshot.post.title,
  summary: snapshot.post.summary,
  tags: [...snapshot.post.tags],
  routePath: snapshot.post.route.path,
  contentPath: snapshot.post.content.path,
  mediaType: snapshot.post.content.mediaType,
  text: snapshot.content.text,
  ...(snapshot.post.content.dependencies?.length ? { dependencies: snapshot.post.content.dependencies } : {}),
})

export const restorePostDraft = (current: PostDraft, historical: Pick<PostSnapshot, 'post' | 'content'>): PostDraft => ({
  ...postDraft(historical), routePath: current.routePath, contentPath: current.contentPath,
})

export const draftChanges = ({ text: beforeText, ...before }: PostDraft, { text: afterText, ...after }: PostDraft) => ({
  content: beforeText !== afterText,
  metadata: JSON.stringify({ ...before, dependencies: before.dependencies ?? [] })
    !== JSON.stringify({ ...after, dependencies: after.dependencies ?? [] }),
})

export const createCommand = (revision: string, draft: PostDraft): AdminCreatePost => ({
  expectedManifestRevision: revision, title: draft.title, summary: draft.summary,
  tags: draft.tags, routePath: draft.routePath,
  content: { path: draft.contentPath, mediaType: draft.mediaType, text: draft.text },
  ...(draft.dependencies?.length ? { dependencies: draft.dependencies } : {}),
})

export const updateCommand = (snapshot: PostSnapshot, draft: PostDraft): AdminUpdatePost => {
  const before = postDraft(snapshot)
  const patch: AdminUpdatePost['patch'] = {}
  if (before.title !== draft.title) patch.title = draft.title
  if (before.summary !== draft.summary) patch.summary = draft.summary
  if (JSON.stringify(before.tags) !== JSON.stringify(draft.tags)) patch.tags = draft.tags
  if (before.routePath !== draft.routePath) patch.routePath = draft.routePath
  if (JSON.stringify(before.dependencies ?? []) !== JSON.stringify(draft.dependencies ?? [])) patch.dependencies = draft.dependencies ?? []
  if (before.text !== draft.text || before.mediaType !== draft.mediaType) {
    patch.content = { text: draft.text, ...(before.mediaType !== draft.mediaType ? { mediaType: draft.mediaType } : {}) }
  }
  return { expected: { manifestRevision: snapshot.manifestRevision, ...(patch.content ? { contentRevision: snapshot.content.revision } : {}) }, patch }
}
