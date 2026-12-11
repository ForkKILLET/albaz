import path from 'node:path'
import { ManifestRelativePath } from '@albaz/schema'
import type { ManifestV1 } from '@albaz/schema'
import { InvalidCommandError, PostNotFoundError, RevisionConflictError } from './errors'
import { rewriteMovedLinks } from './markdown'
import type { FileChange, RepositoryMutation, MutationResult } from './models'
import type { BlogRepository } from './repository'
import { revisionOf } from './revision'

export interface ContentMovePlan {
  id: string
  sourcePath: string
  destinationPath: string
  manifestRevision: string
  contentRevisions: Record<string, string>
  affectedPosts: { id: string, contentPath: string, destinationPath: string, before: string, after: string, rewrittenLinks: number }[]
  changes: FileChange[]
  warnings: string[]
}

export type ContentMoveResult = MutationResult & { moves: { from: string, to: string }[], plan: ContentMovePlan }
export type ContentMoveExpectation = Pick<ContentMovePlan, 'id' | 'destinationPath' | 'manifestRevision' | 'contentRevisions'>

export const planMove = async (repository: BlogRepository, id: string, destinationPath: string): Promise<ContentMovePlan> => {
  const snapshot = await repository.readManifest()
  const current = snapshot.manifest.posts.find(post => post.id === id)
  if (! current) throw new PostNotFoundError(id)
  const sourcePath = current.content.path
  if (! ManifestRelativePath.safeParse(destinationPath).success || destinationPath === '@albaz' || destinationPath.startsWith('@albaz/')) throw new InvalidCommandError('Invalid destination content path')
  if (sourcePath === destinationPath) throw new InvalidCommandError('Source and destination are identical')
  if (snapshot.manifest.posts.some(post => post.content.path === destinationPath)) throw new InvalidCommandError(`Destination is already referenced: ${destinationPath}`)
  if (current.content.mediaType === 'text/html' && path.posix.dirname(sourcePath) !== path.posix.dirname(destinationPath)) throw new InvalidCommandError('Moving HTML content across directories is not supported')
  await repository.assertNewContentPath?.(destinationPath)
  const plan: ContentMovePlan = { id, sourcePath, destinationPath, manifestRevision: snapshot.revision, contentRevisions: Object.create(null) as Record<string, string>, affectedPosts: [], changes: [], warnings: [] }
  for (const post of snapshot.manifest.posts) {
    if (post.id !== id && post.content.mediaType !== 'text/markdown') continue
    const content = await repository.readContent(post.content.path)
    // Every scanned source participates in concurrency checks, including unchanged links.
    plan.contentRevisions[post.content.path] = content.revision
    const nextPath = post.id === id ? destinationPath : post.content.path
    const rewritten = post.content.mediaType === 'text/markdown'
      ? rewriteMovedLinks(content.text, post.content.path, nextPath, sourcePath, destinationPath)
      : { text: content.text, rewrittenLinks: 0, warnings: [] }
    if (post.id !== id && rewritten.text === content.text) continue
    if (post.content.revision !== content.revision) throw new InvalidCommandError(`Synchronize content before moving: ${post.content.path}`)
    if (revisionOf(content.text) !== content.revision) throw new InvalidCommandError(`Cannot rewrite non-UTF-8 content: ${post.content.path}`)
    plan.affectedPosts.push({ id: post.id, contentPath: post.content.path, destinationPath: nextPath, before: content.text, after: rewritten.text, rewrittenLinks: rewritten.rewrittenLinks })
    plan.warnings.push(...rewritten.warnings.map(warning => `${post.content.path}: ${warning}`))
  }
  plan.changes = [{ path: '@albaz/index.json', kind: 'modified' }, { path: destinationPath, kind: 'created' }, { path: sourcePath, kind: 'deleted' }, ...plan.affectedPosts.filter(post => post.id !== id).map(post => ({ path: post.contentPath, kind: 'modified' as const }))]
  return plan
}

export const executeMove = async (repository: BlogRepository, expected: ContentMoveExpectation): Promise<ContentMoveResult> => {
  const snapshot = await repository.readManifest()
  if (snapshot.revision !== expected.manifestRevision) throw new RevisionConflictError('manifest', '@albaz/index.json', expected.manifestRevision, snapshot.revision)
  const plan = await planMove(repository, expected.id, expected.destinationPath)
  if (plan.manifestRevision !== expected.manifestRevision) throw new RevisionConflictError('manifest', '@albaz/index.json', expected.manifestRevision, plan.manifestRevision)
  for (const [file, revision] of Object.entries(plan.contentRevisions)) {
    if (expected.contentRevisions[file] !== revision) throw new RevisionConflictError('content', file, expected.contentRevisions[file] ?? null, revision)
  }
  const manifest: ManifestV1 = { ...snapshot.manifest, posts: snapshot.manifest.posts.map(post => {
    const affected = plan.affectedPosts.find(entry => entry.id === post.id)
    return affected ? { ...post, content: { ...post.content, path: affected.destinationPath, revision: revisionOf(affected.after) } } : post
  }) }
  const contentWrites: NonNullable<RepositoryMutation['contentWrites']> = plan.affectedPosts.map(post => ({ path: post.destinationPath, text: post.after, expectedRevision: post.id === plan.id ? null : plan.contentRevisions[post.contentPath]! }))
  contentWrites.push({ path: plan.sourcePath, text: null, expectedRevision: plan.contentRevisions[plan.sourcePath]! })
  const result = await repository.apply({ expectedManifestRevision: plan.manifestRevision, manifest, contentWrites, contentChecks: Object.entries(plan.contentRevisions).map(([path, expectedRevision]) => ({ path, expectedRevision })) })
  return { ...result, moves: [{ from: plan.sourcePath, to: plan.destinationPath }], plan }
}
