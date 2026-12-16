import { randomUUID } from 'node:crypto'

import { MANIFEST_PATH, ManifestV1 } from '@albaz/schema'
import type { ManifestPostV1 } from '@albaz/schema'

import type {
  CreatePostCommand,
  ImportPostCommand,
  RemovePostCommand,
  SyncContentCommand,
  UpdateBlogCommand,
  UpdatePostCommand,
} from './commands'
import {
  InvalidCommandError,
  ContentReadError,
  ManifestValidationError,
  PathOutsideDataRootError,
  PostNotFoundError,
  RevisionConflictError,
} from './errors'
import type {
  BlogSnapshot,
  ContentStatusReport,
  ContentSyncEntry,
  ContentSyncResult,
  MutationResult,
  PostContentStatus,
  PostSnapshot,
  RepositoryMutation,
  RemovePostResult,
  ValidationIssue,
  ValidationReport,
} from './models'
import type { BlogRepository } from './repository'
import { revisionOf } from './revision'
import { executeMove, planMove, type ContentMovePlan, type ContentMoveExpectation } from './move'

export interface AdminServiceOptions {
  repository: BlogRepository
  now?: () => Date
  generateId?: () => string
}

const schemaIssues = (issues: readonly { message: string, path: PropertyKey[] }[]): ValidationIssue[] =>
  issues.map(issue => ({
    severity: 'error',
    code: 'manifest_invalid',
    message: issue.message,
    path: issue.path.map(String).join('.'),
  }))

const assertManifestRevision = (
  expected: string,
  snapshot: BlogSnapshot,
): void => {
  if (expected !== snapshot.revision) {
    throw new RevisionConflictError(
      'manifest',
      MANIFEST_PATH,
      expected,
      snapshot.revision,
    )
  }
}

const validateManifest = (input: ManifestV1): ManifestV1 => {
  const parsed = ManifestV1.safeParse(input)
  if (! parsed.success) {
    throw new ManifestValidationError(schemaIssues(parsed.error.issues))
  }
  return parsed.data
}

const findPost = (manifest: ManifestV1, id: string): ManifestPostV1 => {
  const post = manifest.posts.find(candidate => candidate.id === id)
  if (! post) throw new PostNotFoundError(id)
  return post
}

const selectedPosts = (
  manifest: ManifestV1,
  ids: readonly string[] | undefined,
): ManifestPostV1[] => {
  if (ids === undefined) return manifest.posts
  const selected = new Set(ids)
  for (const id of selected) findPost(manifest, id)
  return manifest.posts.filter(post => selected.has(post.id))
}

export class AdminService {
  readonly repository: BlogRepository
  readonly now: () => Date
  readonly generateId: () => string

  constructor({
    repository,
    now = () => new Date(),
    generateId = randomUUID,
  }: AdminServiceOptions) {
    this.repository = repository
    this.now = now
    this.generateId = generateId
  }

  getSnapshot(): Promise<BlogSnapshot> {
    return this.repository.readManifest()
  }

  async getPost(id: string): Promise<PostSnapshot> {
    const snapshot = await this.getSnapshot()
    const post = findPost(snapshot.manifest, id)

    return {
      post,
      manifestRevision: snapshot.revision,
      content: await this.repository.readContent(post.content.path),
    }
  }

  validate(): Promise<ValidationReport> {
    return this.repository.validate()
  }

  planPostContentMove(id: string, destinationPath: string): Promise<ContentMovePlan> {
    return planMove(this.repository, id, destinationPath)
  }

  movePostContent(plan: ContentMoveExpectation) {
    return executeMove(this.repository, plan)
  }

  async getContentStatus(
    ids?: readonly string[],
  ): Promise<ContentStatusReport> {
    const snapshot = await this.getSnapshot()
    const posts: PostContentStatus[] = []

    for (const post of selectedPosts(snapshot.manifest, ids)) {
      const base = {
        id: post.id,
        routePath: post.route.path,
        contentPath: post.content.path,
        recordedRevision: post.content.revision ?? null,
      }
      try {
        const content = await this.repository.readContent(post.content.path)
        posts.push({
          ...base,
          actualRevision: content.revision,
          state: post.content.revision === undefined
            ? 'uninitialized'
            : post.content.revision === content.revision
              ? 'clean'
              : 'modified',
        })
      }
      catch (error) {
        if (error instanceof PathOutsideDataRootError) {
          posts.push({
            ...base,
            actualRevision: null,
            state: 'outside-data-root',
            message: error.message,
          })
        }
        else if (error instanceof ContentReadError) {
          posts.push({
            ...base,
            actualRevision: null,
            state: error.reason === 'missing' ? 'missing' : 'unreadable',
            message: error.message,
          })
        }
        else {
          posts.push({
            ...base,
            actualRevision: null,
            state: 'unreadable',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
    }

    return {
      clean: posts.every(post => post.state === 'clean'),
      manifestRevision: snapshot.revision,
      posts,
    }
  }

  async syncContent(command: SyncContentCommand): Promise<ContentSyncResult> {
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expectedManifestRevision, snapshot)
    const selected = selectedPosts(snapshot.manifest, command.ids)
    const selectedIds = new Set(selected.map(post => post.id))
    const entries: ContentSyncEntry[] = []
    const replacements = new Map<string, ManifestPostV1>()
    const contentChecks = []
    const now = this.now().toISOString()

    for (const post of selected) {
      const content = await this.repository.readContent(post.content.path)
      const expectedRevision = command.contentRevisions?.[post.id]
      if (expectedRevision !== undefined && expectedRevision !== content.revision) {
        throw new RevisionConflictError('content', post.content.path, expectedRevision, content.revision)
      }
      const previousRevision = post.content.revision ?? null
      const state = previousRevision === null
        ? 'initialized'
        : previousRevision === content.revision
          ? 'clean'
          : 'updated'
      entries.push({
        id: post.id,
        routePath: post.route.path,
        contentPath: post.content.path,
        previousRevision,
        revision: content.revision,
        state,
      })
      if (state === 'clean') continue

      replacements.set(post.id, {
        ...post,
        updatedAt: state === 'updated' ? now : post.updatedAt,
        content: {
          ...post.content,
          revision: content.revision,
        },
      })
      contentChecks.push({
        path: post.content.path,
        expectedRevision: content.revision,
      })
    }

    if (! replacements.size) {
      return {
        manifestRevision: snapshot.revision,
        changes: [],
        posts: entries,
      }
    }

    const manifest = validateManifest({
      ...snapshot.manifest,
      posts: snapshot.manifest.posts.map(post =>
        selectedIds.has(post.id) ? replacements.get(post.id) ?? post : post),
    })
    const result = await this.repository.apply({
      expectedManifestRevision: snapshot.revision,
      manifest,
      contentChecks,
    })
    return { ...result, posts: entries }
  }

  async updateBlog(command: UpdateBlogCommand): Promise<MutationResult> {
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expectedManifestRevision, snapshot)

    const blog = { ...snapshot.manifest.blog }
    if (command.title !== undefined) blog.title = command.title
    if (command.favicon === null) delete blog.favicon
    else if (command.favicon !== undefined) blog.favicon = command.favicon
    if (command.footer === null) {
      delete blog.footer
    }
    else if (command.footer !== undefined) {
      blog.footer = { ...command.footer }
    }

    if (JSON.stringify(snapshot.manifest.blog) === JSON.stringify(blog)) {
      return { manifestRevision: snapshot.revision, changes: [] }
    }

    const manifest = validateManifest({
      ...snapshot.manifest,
      blog,
    })
    return this.repository.apply({
      expectedManifestRevision: snapshot.revision,
      manifest,
    })
  }

  async listImportableFiles() {
    if (! this.repository.listImportableFiles) throw new InvalidCommandError('File imports are not supported')
    const { manifest } = await this.getSnapshot()
    const indexed = new Set(manifest.posts.map(post => post.content.path))
    return (await this.repository.listImportableFiles()).filter(file => ! indexed.has(file.path))
  }

  async previewImport(contentPath: string) {
    if (! this.repository.readImportableFile) throw new InvalidCommandError('File imports are not supported')
    const { revision, manifest } = await this.getSnapshot()
    if (manifest.posts.some(post => post.content.path === contentPath)) throw new InvalidCommandError(`Already indexed: ${contentPath}`)
    return { ...await this.repository.readImportableFile(contentPath), manifestRevision: revision }
  }

  async importPost(command: ImportPostCommand): Promise<MutationResult & { id: string }> {
    if (! this.repository.readImportableFile) throw new InvalidCommandError('File imports are not supported')
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expectedManifestRevision, snapshot)
    const { path, mediaType, revision } = await this.repository.readImportableFile(command.contentPath)
    if (revision !== command.expectedContentRevision) {
      throw new RevisionConflictError('content', path, command.expectedContentRevision, revision)
    }
    return this.registerPost(snapshot, command, { path, mediaType, revision }, {
      contentChecks: [{ path, expectedRevision: revision }],
    })
  }

  async createPost(command: CreatePostCommand): Promise<MutationResult & { id: string }> {
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expectedManifestRevision, snapshot)
    const { path, mediaType, text } = command.content
    return this.registerPost(snapshot, command, { path, mediaType, revision: revisionOf(text) }, {
      content: { path, text, expectedRevision: null },
    })
  }

  private async registerPost(snapshot: BlogSnapshot, command: Omit<CreatePostCommand, 'content'>,
    content: ManifestPostV1['content'], mutation: Pick<RepositoryMutation, 'content' | 'contentChecks'>,
  ): Promise<MutationResult & { id: string }> {
    const id = this.generateId()
    const now = this.now().toISOString()
    const post: ManifestPostV1 = {
      id,
      route: { path: command.routePath },
      title: command.title,
      summary: command.summary,
      createdAt: command.createdAt ?? now,
      updatedAt: now,
      tags: [...command.tags],
      content: {
        ...content,
        ...(command.dependencies?.length ? { dependencies: command.dependencies } : {}),
        ...(content.mediaType === 'text/typst' && command.typstPackages?.length ? { typst: { packages: command.typstPackages } } : {}),
      },
    }
    const manifest = validateManifest({
      ...snapshot.manifest,
      posts: [...snapshot.manifest.posts, post],
    })
    const result = await this.repository.apply({
      expectedManifestRevision: snapshot.revision,
      manifest,
      ...mutation,
    })
    return { ...result, id }
  }

  async updatePost(command: UpdatePostCommand): Promise<MutationResult> {
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expected.manifestRevision, snapshot)
    const current = findPost(snapshot.manifest, command.id)

    let contentWrite: {
      path: string
      text: string
      expectedRevision: string
    } | undefined
    let contentChanged = false
    if (command.patch.content) {
      if (! command.expected.contentRevision) {
        throw new InvalidCommandError(
          'expected.contentRevision is required when updating post content',
        )
      }
      const content = await this.repository.readContent(current.content.path)
      if (content.revision !== command.expected.contentRevision) {
        throw new RevisionConflictError(
          'content',
          current.content.path,
          command.expected.contentRevision,
          content.revision,
        )
      }
      contentChanged = content.text !== command.patch.content.text
      if (contentChanged) {
        contentWrite = {
          path: current.content.path,
          text: command.patch.content.text,
          expectedRevision: content.revision,
        }
      }
    }

    const nextPost: ManifestPostV1 = {
      ...current,
      route: command.patch.routePath === undefined
        ? current.route
        : { ...current.route, path: command.patch.routePath },
      title: command.patch.title ?? current.title,
      summary: command.patch.summary ?? current.summary,
      tags: command.patch.tags === undefined ? current.tags : [...command.patch.tags],
      content: command.patch.content?.mediaType === undefined
        ? command.patch.content
          ? {
              ...current.content,
              revision: revisionOf(command.patch.content.text),
            }
          : current.content
        : {
            ...current.content,
            mediaType: command.patch.content.mediaType,
            revision: revisionOf(command.patch.content.text),
          },
    }
    if (command.patch.dependencies) {
      nextPost.content = { ...nextPost.content, dependencies: command.patch.dependencies }
      if (! command.patch.dependencies.length) delete nextPost.content.dependencies
    }
    if (command.patch.typstPackages || (current.content.typst?.packages && nextPost.content.mediaType !== 'text/typst')) {
      const typst = { ...current.content.typst }
      if (nextPost.content.mediaType === 'text/typst' && command.patch.typstPackages?.length) typst.packages = command.patch.typstPackages
      else delete typst.packages
      nextPost.content = { ...nextPost.content, typst }
      if (! Object.keys(typst).length) delete nextPost.content.typst
    }
    const postChanged = JSON.stringify(nextPost) !== JSON.stringify(current)
    if (! postChanged && ! contentChanged) {
      return {
        manifestRevision: snapshot.revision,
        contentRevision: command.expected.contentRevision,
        changes: [],
      }
    }
    nextPost.updatedAt = this.now().toISOString()

    const manifest = validateManifest({
      ...snapshot.manifest,
      posts: snapshot.manifest.posts.map(post => post.id === command.id ? nextPost : post),
    })
    const result = await this.repository.apply({
      expectedManifestRevision: snapshot.revision,
      manifest,
      content: contentWrite,
    })
    if (command.patch.content && ! contentWrite) {
      return {
        ...result,
        contentRevision: command.expected.contentRevision,
      }
    }
    return result
  }

  async removePost(command: RemovePostCommand): Promise<RemovePostResult> {
    const snapshot = await this.getSnapshot()
    assertManifestRevision(command.expectedManifestRevision, snapshot)
    const current = findPost(snapshot.manifest, command.id)
    const manifest = validateManifest({
      ...snapshot.manifest,
      posts: snapshot.manifest.posts.filter(post => post.id !== command.id),
    })
    const result = await this.repository.apply({
      expectedManifestRevision: snapshot.revision,
      manifest,
    })
    return {
      ...result,
      retainedContentPath: current.content.path,
    }
  }
}

export const createAdminService = (options: AdminServiceOptions): AdminService =>
  new AdminService(options)
