import fs from 'node:fs/promises'
import path from 'node:path'

import { openFileSystemAdmin } from '@albaz/admin-core'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import {
  formatCreatedPost,
  formatMutation,
  formatRemovedPost,
} from '../format'
import { createAdminCliWorkflow } from '../workflow'
import type { UpdatePostIntent } from '../workflow'

type MediaType = 'text/markdown' | 'text/html'

export interface CreatePostOptions {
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
  title?: string
  summary?: string
  tag?: string[]
  clearTags?: boolean
  routePath?: string
  contentFile?: string
  mediaType?: MediaType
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
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).setBlogTitle(title)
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
  const result = await createAdminCliWorkflow(admin).createPost({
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

  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const patch: UpdatePostIntent['patch'] = {}
  if (options.title !== undefined) patch.title = options.title
  if (options.summary !== undefined) patch.summary = options.summary
  if (options.routePath !== undefined) patch.routePath = options.routePath
  if (options.clearTags) patch.tags = []
  else if (options.tag !== undefined) patch.tags = options.tag

  if (hasContentPatch) {
    patch.content = {
      ...(options.contentFile === undefined
        ? {}
        : { text: await readContentFile(options.contentFile) }),
      mediaType: options.mediaType,
    }
  }

  if (! Object.keys(patch).length) {
    throw new AdminCliError('empty_patch', 'At least one post update option is required')
  }

  const result = await createAdminCliWorkflow(admin).updatePost({
    id,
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
): Promise<void> => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const result = await createAdminCliWorkflow(admin).removePost(id)
  context.write(result, formatRemovedPost(id, result, { color: context.color }))
}
