import fs from 'node:fs/promises'
import path from 'node:path'

import { openFileSystemAdmin } from '@albaz/admin-core'
import type { UpdatePostCommand } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import {
  formatCreatedPost,
  formatMutation,
  formatRemovedPost,
} from '../format'

type MediaType = 'text/markdown' | 'text/html'

export interface SetBlogTitleOptions {
  manifestRevision: string
}

export interface CreatePostOptions {
  manifestRevision: string
  title: string
  summary: string
  tag: string[]
  routePath: string
  contentPath: string
  contentFile: string
  mediaType: MediaType
  createdAt?: string
}

export interface UpdatePostOptions {
  manifestRevision: string
  contentRevision?: string
  title?: string
  summary?: string
  tag?: string[]
  clearTags?: boolean
  routePath?: string
  contentFile?: string
  mediaType?: MediaType
}

export interface RemovePostOptions {
  manifestRevision: string
}

const readContentFile = async (filename: string): Promise<string> => {
  const resolved = path.resolve(filename)
  try {
    return await fs.readFile(resolved, 'utf8')
  }
  catch (cause) {
    throw new AdminCliError(
      'content_file_unreadable',
      `Cannot read content file: ${resolved}`,
      1,
      { cause },
    )
  }
}

export const setBlogTitle = async (
  context: CommandContext,
  title: string,
  options: SetBlogTitleOptions,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await admin.updateBlog({
    expectedManifestRevision: options.manifestRevision,
    title,
  })
  context.write(
    result,
    formatMutation(`Blog title updated: ${title}`, result, {
      color: context.color,
    }),
  )
}

export const createPost = async (
  context: CommandContext,
  options: CreatePostOptions,
): Promise<void> => {
  const text = await readContentFile(options.contentFile)
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await admin.createPost({
    expectedManifestRevision: options.manifestRevision,
    title: options.title,
    summary: options.summary,
    tags: options.tag,
    routePath: options.routePath,
    content: {
      path: options.contentPath,
      mediaType: options.mediaType,
      text,
    },
    createdAt: options.createdAt,
  })
  context.write(result, formatCreatedPost(result, { color: context.color }))
}

export const updatePost = async (
  context: CommandContext,
  id: string,
  options: UpdatePostOptions,
): Promise<void> => {
  const hasContentPatch = options.contentFile !== undefined || options.mediaType !== undefined
  if (hasContentPatch && ! options.contentRevision) {
    throw new AdminCliError(
      'content_revision_required',
      '--content-revision is required with --content-file or --media-type',
    )
  }

  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const patch: UpdatePostCommand['patch'] = {}
  if (options.title !== undefined) patch.title = options.title
  if (options.summary !== undefined) patch.summary = options.summary
  if (options.routePath !== undefined) patch.routePath = options.routePath
  if (options.clearTags) patch.tags = []
  else if (options.tag !== undefined) patch.tags = options.tag

  if (hasContentPatch) {
    const text = options.contentFile === undefined
      ? (await admin.getPost(id)).content.text
      : await readContentFile(options.contentFile)
    patch.content = {
      text,
      mediaType: options.mediaType,
    }
  }

  if (! Object.keys(patch).length) {
    throw new AdminCliError('empty_patch', 'At least one post update option is required')
  }

  const result = await admin.updatePost({
    id,
    expected: {
      manifestRevision: options.manifestRevision,
      contentRevision: options.contentRevision,
    },
    patch,
  })
  context.write(
    result,
    formatMutation(`Post updated: ${id}`, result, { color: context.color }),
  )
}

export const removePost = async (
  context: CommandContext,
  id: string,
  options: RemovePostOptions,
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await admin.removePost({
    id,
    expectedManifestRevision: options.manifestRevision,
  })
  context.write(result, formatRemovedPost(id, result, { color: context.color }))
}
