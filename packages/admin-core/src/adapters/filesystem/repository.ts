import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'

import {
  MANIFEST_PATH,
  ContentDependency,
  ManifestRelativePath,
  ManifestV1,
  resolveContentLink,
} from '@albaz/schema'

import {
  ContentReadError,
  ContentAlreadyExistsError,
  DataRootError,
  InvalidCommandError,
  ManifestReadError,
  ManifestValidationError,
  PathOutsideDataRootError,
} from '../../errors'
import type {
  BlogSnapshot,
  ContentSnapshot,
  ImportableFile,
  MutationResult,
  RepositoryMutation,
  ValidationIssue,
  ValidationReport,
} from '../../models'
import type { BlogRepository } from '../../repository'
import { withWriteLock } from './lock'
import { resolveDataPathForWrite, resolveExistingDataPath } from './paths'
import {
  hasPendingTransactions,
  persistMutation,
  recoverTransactions,
} from './transactions'
import { revisionOf } from '../../revision'
import { extractMarkdownLinks } from '../../markdown'

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error

export const serializeManifest = (manifest: ManifestV1): Uint8Array =>
  Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)

const schemaIssues = (issues: readonly { message: string, path: PropertyKey[] }[]): ValidationIssue[] =>
  issues.map(issue => ({
    severity: 'error',
    code: 'manifest_invalid',
    message: issue.message,
    path: issue.path.map(String).join('.'),
  }))

const mediaTypeByExtension = new Map<string, ImportableFile['mediaType']>([
  ['.md', 'text/markdown'], ['.markdown', 'text/markdown'],
  ['.htm', 'text/html'], ['.html', 'text/html'], ['.typ', 'text/typst'],
])
const mediaTypeFor = (file: string) => mediaTypeByExtension.get(path.posix.extname(file).toLowerCase())
const importMediaType = (file: string): ImportableFile['mediaType'] | undefined => {
  if (! ManifestRelativePath.safeParse(file).success || file.split('/').some(part => part.startsWith('.') || part === '@albaz')) return
  return mediaTypeFor(file)
}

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
    let dataRoot: string
    try {
      dataRoot = await fs.realpath(requestedRoot)
      const stat = await fs.stat(dataRoot)
      if (! stat.isDirectory()) throw new DataRootError(dataDir)
    }
    catch (cause) {
      if (cause instanceof DataRootError) throw cause
      throw new DataRootError(dataDir, { cause })
    }

    const repository = new FileSystemBlogRepository(dataRoot)
    if (await hasPendingTransactions(dataRoot)) {
      await withWriteLock(dataRoot, () => recoverTransactions(dataRoot))
    }
    return repository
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

  private async resolveDependency(file: string): Promise<string> {
    const target = await resolveExistingDataPath(this.dataRoot, ContentDependency.shape.path.parse(file))
    const relative = path.relative(this.dataRoot, target).split(path.sep).join('/')
    if (! ContentDependency.shape.path.safeParse(relative).success || ! (await fs.stat(target)).isFile()) {
      throw new ContentReadError(file, 'not-file')
    }
    return target
  }

  async readDependencyRevision(file: string): Promise<string | null> {
    try { return revisionOf(await fs.readFile(await this.resolveDependency(file))) }
    catch (cause) { if (isNodeError(cause) && cause.code === 'ENOENT') return null; throw cause }
  }

  async listImportableFiles(): Promise<ImportableFile[]> {
    const files: ImportableFile[] = []
    const visit = async (dir = '') => {
      for (const entry of await fs.readdir(path.join(this.dataRoot, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === '@albaz') continue
        const file = dir ? `${dir}/${entry.name}` : entry.name
        if (! ManifestRelativePath.safeParse(file).success) continue
        if (entry.isDirectory()) await visit(file)
        else if (entry.isFile()) {
          const mediaType = importMediaType(file)
          if (mediaType) files.push({ path: file, mediaType })
        }
      }
    }
    await visit()
    return files.sort((a, b) => a.path.localeCompare(b.path))
  }

  async readImportableFile(file: string): Promise<ImportableFile & ContentSnapshot> {
    const mediaType = importMediaType(file)
    if (! mediaType) throw new InvalidCommandError(`Unsupported import path: ${file}`)
    const target = await resolveDataPathForWrite(this.dataRoot, file)
    if (target !== path.resolve(this.dataRoot, file)) throw new InvalidCommandError(`Cannot import symlinked content: ${file}`)
    const content = await this.readContent(file)
    if (revisionOf(content.text) !== content.revision) throw new InvalidCommandError(`Import requires UTF-8 text: ${file}`)
    return { path: file, mediaType, ...content }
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

    const postsByContentPath = new Map(
      snapshot.manifest.posts.map(post => [post.content.path, post]),
    )

    for (const post of snapshot.manifest.posts) {
      for (const dependency of post.content.dependencies ?? []) {
        try {
          await fs.access(await this.resolveDependency(dependency.path), constants.R_OK)
        }
        catch {
          issues.push({ severity: 'warning', code: 'content_dependency_unavailable',
            message: `Post dependency is unavailable: ${dependency.path}`, path: dependency.path, postId: post.id })
        }
      }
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
        if (post.content.revision === undefined) {
          issues.push({
            severity: 'warning',
            code: 'content_revision_missing',
            message: `Post content revision is not initialized: ${post.content.path}`,
            path: post.content.path,
            postId: post.id,
          })
        }
        else if (post.content.revision !== content.revision) {
          issues.push({
            severity: 'warning',
            code: 'content_revision_mismatch',
            message: `Post content has changed outside Albaz: ${post.content.path}`,
            path: post.content.path,
            postId: post.id,
          })
        }
        if (post.content.mediaType === 'text/markdown') {
          for (const link of extractMarkdownLinks(content.text)) {
            const resolved = resolveContentLink(
              link.href,
              post.content.path,
              postsByContentPath,
            )
            const location = link.line === undefined ? '' : ` at line ${link.line}`
            if (resolved.kind === 'invalid') {
              issues.push({
                severity: 'warning',
                code: 'content_link_invalid',
                message: `Invalid relative Markdown link${location}: ${link.href}`,
                path: post.content.path,
                postId: post.id,
              })
            }
            else if (
              resolved.kind === 'relative'
              && ! resolved.post
              && mediaTypeFor(resolved.contentPath)
            ) {
              issues.push({
                severity: 'warning',
                code: 'content_post_link_missing',
                message: `Relative Markdown link does not reference a post${location}: ${link.href}`,
                path: post.content.path,
                postId: post.id,
              })
            }
          }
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

  async assertNewContentPath(contentPath: string): Promise<void> {
    const target = await resolveDataPathForWrite(this.dataRoot, contentPath)
    try {
      await fs.lstat(target)
      throw new ContentAlreadyExistsError(contentPath)
    }
    catch (error) {
      if (! isNodeError(error) || error.code !== 'ENOENT') throw error
    }
  }

  async apply(mutation: RepositoryMutation): Promise<MutationResult> {
    return withWriteLock(this.dataRoot, async () => {
      const parsed = ManifestV1.safeParse(mutation.manifest)
      if (! parsed.success) {
        throw new ManifestValidationError(schemaIssues(parsed.error.issues))
      }
      const manifestBytes = serializeManifest(parsed.data)
      return persistMutation(this.dataRoot, mutation, manifestBytes)
    })
  }
}

export const openFileSystemRepository = (
  options: OpenFileSystemRepositoryOptions,
): Promise<FileSystemBlogRepository> => FileSystemBlogRepository.open(options)
