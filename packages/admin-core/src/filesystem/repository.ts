import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { MANIFEST_PATH, ManifestV1 } from '@albaz/schema'

import {
  ContentReadError,
  ContentAlreadyExistsError,
  DataRootError,
  ManifestReadError,
  ManifestValidationError,
  PathOutsideDataRootError,
  RevisionConflictError,
  MutationFailedError,
  WriteLockedError,
} from '../errors'
import type {
  BlogSnapshot,
  ContentSnapshot,
  FileChange,
  MutationResult,
  RepositoryMutation,
  ValidationIssue,
  ValidationReport,
} from '../models'
import type { BlogRepository } from '../repository'
import { resolveDataPathForWrite, resolveExistingDataPath } from './paths'

const LOCK_PATH = '@albaz/.admin.lock'

const revisionOf = (bytes: Uint8Array): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error

const serializeManifest = (manifest: ManifestV1): Uint8Array =>
  Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)

const pathExists = async (target: string): Promise<boolean> => {
  try {
    await fs.lstat(target)
    return true
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false
    throw error
  }
}

const stageFile = async (target: string, bytes: Uint8Array): Promise<string> => {
  await fs.mkdir(path.dirname(target), { recursive: true })
  const staged = path.join(
    path.dirname(target),
    `.${path.basename(target)}.albaz-${randomUUID()}.tmp`,
  )
  const handle = await fs.open(staged, 'wx', 0o600)
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  }
  finally {
    await handle.close()
  }
  return staged
}

const replaceFile = async (target: string, bytes: Uint8Array): Promise<void> => {
  const staged = await stageFile(target, bytes)
  try {
    await fs.rename(staged, target)
  }
  catch (error) {
    await fs.rm(staged, { force: true })
    throw error
  }
}

const schemaIssues = (issues: readonly { message: string, path: PropertyKey[] }[]): ValidationIssue[] =>
  issues.map(issue => ({
    severity: 'error',
    code: 'manifest_invalid',
    message: issue.message,
    path: issue.path.map(String).join('.'),
  }))

export interface OpenFileSystemRepositoryOptions {
  dataDir: string
}

export class FileSystemBlogRepository implements BlogRepository {
  readonly dataRoot: string

  private constructor(dataRoot: string) {
    this.dataRoot = dataRoot
  }

  static async open({ dataDir }: OpenFileSystemRepositoryOptions): Promise<FileSystemBlogRepository> {
    const requestedRoot = path.resolve(dataDir)
    try {
      const dataRoot = await fs.realpath(requestedRoot)
      const stat = await fs.stat(dataRoot)
      if (! stat.isDirectory()) throw new DataRootError(dataDir)
      return new FileSystemBlogRepository(dataRoot)
    }
    catch (cause) {
      if (cause instanceof DataRootError) throw cause
      throw new DataRootError(dataDir, { cause })
    }
  }

  private async readManifestBytes(): Promise<Uint8Array> {
    try {
      const manifestPath = await resolveExistingDataPath(this.dataRoot, MANIFEST_PATH)
      return await fs.readFile(manifestPath)
    }
    catch (cause) {
      if (cause instanceof PathOutsideDataRootError) throw cause
      throw new ManifestReadError(MANIFEST_PATH, { cause })
    }
  }

  async readManifest(): Promise<BlogSnapshot> {
    const bytes = await this.readManifestBytes()
    let input: unknown
    try {
      input = JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown
    }
    catch (cause) {
      throw new ManifestValidationError([{
        severity: 'error',
        code: 'manifest_invalid_json',
        message: 'Manifest is not valid JSON',
        path: MANIFEST_PATH,
      }], { cause })
    }

    const parsed = ManifestV1.safeParse(input)
    if (! parsed.success) {
      throw new ManifestValidationError(schemaIssues(parsed.error.issues))
    }

    return {
      manifest: parsed.data,
      revision: revisionOf(bytes),
    }
  }

  async readContent(contentPath: string): Promise<ContentSnapshot> {
    let resolved: string
    try {
      resolved = await resolveExistingDataPath(this.dataRoot, contentPath)
    }
    catch (cause) {
      if (cause instanceof PathOutsideDataRootError) throw cause
      const reason = isNodeError(cause) && cause.code === 'ENOENT'
        ? 'missing'
        : 'unreadable'
      throw new ContentReadError(contentPath, reason, { cause })
    }

    try {
      const stat = await fs.stat(resolved)
      if (! stat.isFile()) {
        throw new ContentReadError(contentPath, 'not-file')
      }
      const bytes = await fs.readFile(resolved)
      return {
        text: bytes.toString('utf8'),
        revision: revisionOf(bytes),
      }
    }
    catch (cause) {
      if (cause instanceof ContentReadError) throw cause
      throw new ContentReadError(contentPath, 'unreadable', { cause })
    }
  }

  async validate(): Promise<ValidationReport> {
    const issues: ValidationIssue[] = []
    let snapshot: BlogSnapshot
    try {
      snapshot = await this.readManifest()
    }
    catch (error) {
      if (error instanceof ManifestValidationError) {
        issues.push(...error.issues)
      }
      else if (error instanceof PathOutsideDataRootError) {
        issues.push({
          severity: 'error',
          code: 'manifest_outside_data_root',
          message: error.message,
          path: error.relativePath,
        })
      }
      else {
        issues.push({
          severity: 'error',
          code: 'manifest_unreadable',
          message: error instanceof Error ? error.message : 'Cannot read manifest',
          path: MANIFEST_PATH,
        })
      }
      return { valid: false, issues }
    }

    for (const post of snapshot.manifest.posts) {
      try {
        const content = await this.readContent(post.content.path)
        if (! content.text.trim()) {
          issues.push({
            severity: 'warning',
            code: 'content_empty',
            message: `Post content is empty: ${post.content.path}`,
            path: post.content.path,
            postId: post.id,
          })
        }
      }
      catch (error) {
        if (error instanceof PathOutsideDataRootError) {
          issues.push({
            severity: 'error',
            code: 'content_outside_data_root',
            message: error.message,
            path: post.content.path,
            postId: post.id,
          })
        }
        else if (error instanceof ContentReadError) {
          const code = error.reason === 'missing'
            ? 'content_missing'
            : error.reason === 'not-file'
              ? 'content_not_file'
              : 'content_unreadable'
          issues.push({
            severity: 'error',
            code,
            message: error.message,
            path: post.content.path,
            postId: post.id,
          })
        }
        else {
          issues.push({
            severity: 'error',
            code: 'content_unreadable',
            message: error instanceof Error ? error.message : 'Cannot read post content',
            path: post.content.path,
            postId: post.id,
          })
        }
      }
    }

    return {
      valid: ! issues.some(issue => issue.severity === 'error'),
      issues,
    }
  }

  private async withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
    const lockPath = await resolveDataPathForWrite(this.dataRoot, LOCK_PATH)
    try {
      await fs.mkdir(lockPath)
    }
    catch (cause) {
      if (isNodeError(cause) && cause.code === 'EEXIST') {
        throw new WriteLockedError(LOCK_PATH, { cause })
      }
      throw cause
    }

    try {
      return await operation()
    }
    finally {
      await fs.rm(lockPath, { recursive: true, force: true })
    }
  }

  async apply(mutation: RepositoryMutation): Promise<MutationResult> {
    return this.withWriteLock(async () => {
      const current = await this.readManifest()
      if (current.revision !== mutation.expectedManifestRevision) {
        throw new RevisionConflictError(
          'manifest',
          MANIFEST_PATH,
          mutation.expectedManifestRevision,
          current.revision,
        )
      }

      const parsed = ManifestV1.safeParse(mutation.manifest)
      if (! parsed.success) {
        throw new ManifestValidationError(schemaIssues(parsed.error.issues))
      }

      const manifestTarget = await resolveExistingDataPath(this.dataRoot, MANIFEST_PATH)
      const manifestBytes = serializeManifest(parsed.data)
      let contentTarget: string | undefined
      let contentBytes: Uint8Array | undefined
      let previousContentBytes: Uint8Array | undefined
      let contentCreated = false

      if (mutation.content) {
        contentTarget = await resolveDataPathForWrite(this.dataRoot, mutation.content.path)
        contentBytes = Buffer.from(mutation.content.text)
        const exists = await pathExists(contentTarget)
        if (mutation.content.expectedRevision === null) {
          if (exists) throw new ContentAlreadyExistsError(mutation.content.path)
          contentCreated = true
        }
        else {
          if (! exists) {
            throw new RevisionConflictError(
              'content',
              mutation.content.path,
              mutation.content.expectedRevision,
              null,
            )
          }
          previousContentBytes = await fs.readFile(contentTarget)
          const actualRevision = revisionOf(previousContentBytes)
          if (actualRevision !== mutation.content.expectedRevision) {
            throw new RevisionConflictError(
              'content',
              mutation.content.path,
              mutation.content.expectedRevision,
              actualRevision,
            )
          }
        }
      }

      let stagedContent: string | undefined
      let stagedManifest: string | undefined
      let contentReplaced = false
      try {
        if (contentTarget && contentBytes) {
          stagedContent = await stageFile(contentTarget, contentBytes)
        }
        stagedManifest = await stageFile(manifestTarget, manifestBytes)

        if (contentTarget && stagedContent) {
          await fs.rename(stagedContent, contentTarget)
          stagedContent = undefined
          contentReplaced = true
        }
        await fs.rename(stagedManifest, manifestTarget)
        stagedManifest = undefined
      }
      catch (cause) {
        if (contentReplaced && contentTarget) {
          try {
            if (contentCreated) await fs.rm(contentTarget, { force: true })
            else if (previousContentBytes) await replaceFile(contentTarget, previousContentBytes)
          }
          catch (rollbackCause) {
            throw new MutationFailedError(
              'Mutation failed and post content could not be rolled back',
              { cause: new AggregateError([cause, rollbackCause]) },
            )
          }
        }
        throw new MutationFailedError('Mutation could not be persisted', { cause })
      }
      finally {
        await Promise.all([
          stagedContent && fs.rm(stagedContent, { force: true }),
          stagedManifest && fs.rm(stagedManifest, { force: true }),
        ])
      }

      const changes: FileChange[] = [{ path: MANIFEST_PATH, kind: 'modified' }]
      if (mutation.content && contentBytes) {
        changes.push({
          path: mutation.content.path,
          kind: contentCreated ? 'created' : 'modified',
        })
      }
      return {
        manifestRevision: revisionOf(manifestBytes),
        contentRevision: contentBytes && revisionOf(contentBytes),
        changes,
      }
    })
  }
}

export const openFileSystemRepository = (
  options: OpenFileSystemRepositoryOptions,
): Promise<FileSystemBlogRepository> => FileSystemBlogRepository.open(options)
