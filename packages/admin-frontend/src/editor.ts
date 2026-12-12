import type { AdminCreatePost, AdminUpdatePost, ManifestMediaType } from '@albaz/schema'
import type { PostSnapshot } from '@albaz/admin-core/models'

export interface PostDraft {
  title: string
  summary: string
  tags: string[]
  routePath: string
  contentPath: string
  mediaType: ManifestMediaType
  text: string
}

export const emptyDraft = (): PostDraft => ({
  title: '', summary: '', tags: [], routePath: '', contentPath: '', mediaType: 'text/markdown', text: '',
})

export const postDraft = (snapshot: PostSnapshot): PostDraft => ({
  title: snapshot.post.title,
  summary: snapshot.post.summary,
  tags: [...snapshot.post.tags],
  routePath: snapshot.post.route.path,
  contentPath: snapshot.post.content.path,
  mediaType: snapshot.post.content.mediaType,
  text: snapshot.content.text,
})

export const draftChanges = ({ text: beforeText, ...before }: PostDraft, { text: afterText, ...after }: PostDraft) => ({
  content: beforeText !== afterText,
  metadata: JSON.stringify(before) !== JSON.stringify(after),
})

export const createCommand = (revision: string, draft: PostDraft): AdminCreatePost => ({
  expectedManifestRevision: revision, title: draft.title, summary: draft.summary,
  tags: draft.tags, routePath: draft.routePath,
  content: { path: draft.contentPath, mediaType: draft.mediaType, text: draft.text },
})

export const updateCommand = (snapshot: PostSnapshot, draft: PostDraft): AdminUpdatePost => {
  const before = postDraft(snapshot)
  const patch: AdminUpdatePost['patch'] = {}
  if (before.title !== draft.title) patch.title = draft.title
  if (before.summary !== draft.summary) patch.summary = draft.summary
  if (JSON.stringify(before.tags) !== JSON.stringify(draft.tags)) patch.tags = draft.tags
  if (before.routePath !== draft.routePath) patch.routePath = draft.routePath
  if (before.text !== draft.text || before.mediaType !== draft.mediaType) {
    patch.content = { text: draft.text, ...(before.mediaType !== draft.mediaType ? { mediaType: draft.mediaType } : {}) }
  }
  return { expected: { manifestRevision: snapshot.manifestRevision, ...(patch.content ? { contentRevision: snapshot.content.revision } : {}) }, patch }
}
