import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  ManifestValidationError,
  openFileSystemAdmin,
} from '@albaz/admin-core'
import { ManifestRelativePath } from '@albaz/schema'

import { loadUserConfig } from '../config'
import type { CommandContext } from '../context'
import { AdminCliError, PostEditError } from '../errors'
import {
  formatCreatedPost,
  formatPostCreatePreview,
} from '../format'
import type { PromptRequest, PromptRunner } from '../prompt'
import { runPrompt } from '../prompt'
import { createAdminCliWorkflow } from '../workflow'
import type { EditorRunner } from './edit'
import { resolveEditor, runEditor } from './edit'

type MediaType = 'text/markdown' | 'text/html'

export interface CreatePostOptions {
  interactive?: boolean
  title?: string
  summary?: string
  tag?: string[]
  routePath?: string
  contentPath?: string
  contentFile?: string
  mediaType?: MediaType
  createdAt?: string
  editor?: string
}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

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

const requireOption = (
  value: string | undefined,
  option: string,
): string => {
  if (value !== undefined && value !== '') return value
  throw new AdminCliError(
    'create_option_required',
    `${option} is required unless --interactive is used`,
  )
}

const askRequired = async (
  prompt: PromptRunner,
  request: PromptRequest,
): Promise<string> => {
  while (true) {
    const value = (await prompt(request)).trim()
    if (value) return value
  }
}

const askMediaType = async (
  prompt: PromptRunner,
): Promise<MediaType> => {
  while (true) {
    const value = await prompt({
      message: 'Media type',
      defaultValue: 'text/markdown',
    })
    if (value === 'text/markdown' || value === 'text/html') return value
  }
}

const relativePathIssue = (value: string): string | undefined => {
  const result = ManifestRelativePath.safeParse(value)
  return result.success ? undefined : result.error.issues[0]?.message
}

const askRelativePath = async (
  prompt: PromptRunner,
  request: Omit<PromptRequest, 'validate'>,
): Promise<string> => {
  while (true) {
    const value = (await prompt({
      ...request,
      validate: relativePathIssue,
    })).trim()
    if (! relativePathIssue(value)) return value
  }
}

const defaultContentPath = (
  routePath: string,
  mediaType: MediaType,
): string => {
  if (path.posix.extname(routePath)) return routePath
  return `${routePath}${mediaType === 'text/html' ? '.html' : '.md'}`
}

interface ResolvedCreateOptions {
  title: string
  summary: string
  tags: string[]
  routePath: string
  contentPath: string
  contentFile?: string
  mediaType: MediaType
  createdAt?: string
  editor?: string
}

const shouldCreateInteractively = (options: CreatePostOptions): boolean =>
  options.interactive === true
  || Object.entries(options).every(([name, value]) =>
    name === 'interactive' || value === undefined)

const resolveCreateOptions = async (
  options: CreatePostOptions,
  prompt: PromptRunner,
): Promise<ResolvedCreateOptions> => {
  if (! shouldCreateInteractively(options)) {
    return {
      title: requireOption(options.title, '--title'),
      summary: options.summary ?? '',
      tags: options.tag ?? [],
      routePath: requireOption(options.routePath, '--route-path'),
      contentPath: requireOption(options.contentPath, '--content-path'),
      contentFile: requireOption(options.contentFile, '--content-file'),
      mediaType: requireOption(options.mediaType, '--media-type') as MediaType,
      createdAt: options.createdAt,
      editor: options.editor,
    }
  }

  const title = options.title ?? await askRequired(prompt, {
    message: 'Title',
    style: 'title',
  })
  const summary = options.summary ?? await prompt({
    message: 'Summary',
    defaultValue: '',
  })
  const tags = options.tag ?? (await prompt({
    message: 'Tags (comma-separated)',
    defaultValue: '',
  }))
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)
  const routePath = options.routePath ?? await askRelativePath(prompt, {
    message: 'Route path',
  })
  const mediaType = options.mediaType ?? await askMediaType(prompt)
  const contentPath = options.contentPath ?? await askRelativePath(prompt, {
    message: 'Content path',
    defaultValue: defaultContentPath(routePath, mediaType),
  })

  return {
    title,
    summary,
    tags,
    routePath,
    contentPath,
    contentFile: options.contentFile,
    mediaType,
    createdAt: options.createdAt,
    editor: options.editor,
  }
}

export const createPost = async (
  context: CommandContext,
  options: CreatePostOptions,
  prompt: PromptRunner = runPrompt,
  editorRunner: EditorRunner = runEditor,
): Promise<void> => {
  const contextualPrompt: PromptRunner = request => prompt({
    ...request,
    color: request.color ?? context.color,
  })
  const resolved = await resolveCreateOptions(options, contextualPrompt)
  if (shouldCreateInteractively(options)) {
    context.writeError(`${formatPostCreatePreview(resolved, {
      color: context.color,
    })}\n\n`)
  }
  let editDir: string | undefined
  let editedFile: string | undefined
  let preserveEditedFile = false

  try {
    let text: string
    if (resolved.contentFile) {
      text = await readContentFile(resolved.contentFile)
    }
    else {
      const userConfig = await loadUserConfig()
      const editor = resolveEditor(resolved.editor, userConfig.editor)
      editDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-create-'))
      const extension = path.posix.extname(resolved.contentPath)
        || (resolved.mediaType === 'text/html' ? '.html' : '.md')
      editedFile = path.join(editDir, `post${extension}`)
      await fs.writeFile(editedFile, '', {
        encoding: 'utf8',
        mode: 0o600,
      })
      try {
        await editorRunner(editor, editedFile)
        text = await fs.readFile(editedFile, 'utf8')
      }
      catch (cause) {
        preserveEditedFile = true
        throw new PostEditError(
          'editor_failed',
          `Editor did not complete: ${messageOf(cause)}`,
          editedFile,
          { cause },
        )
      }
    }

    const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
    let result
    try {
      result = await createAdminCliWorkflow(admin).createPost({
        title: resolved.title,
        summary: resolved.summary,
        tags: resolved.tags,
        routePath: resolved.routePath,
        content: {
          path: resolved.contentPath,
          mediaType: resolved.mediaType,
          text,
        },
        createdAt: resolved.createdAt,
      })
    }
    catch (cause) {
      if (editedFile) {
        preserveEditedFile = true
        throw new PostEditError(
          'create_save_failed',
          `Cannot create the post: ${messageOf(cause)}`,
          editedFile,
          {
            cause,
            issues: cause instanceof ManifestValidationError
              ? cause.issues
              : undefined,
          },
        )
      }
      throw cause
    }
    context.write(result, formatCreatedPost(result, { color: context.color }))
  }
  finally {
    if (editDir && ! preserveEditedFile) {
      await fs.rm(editDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
