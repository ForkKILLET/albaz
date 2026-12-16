import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { AdminCoreError, ManifestValidationError } from '@albaz/admin-core'
import { contentExtension, draftKey, ManifestMediaType, type ArticleDraft } from '@albaz/schema'

import { GitCommitError, openMutationAdmin } from '../mutation'
import { loadUserConfig } from '../config'
import { clearSavedDraft, selectDraft, type DraftOptions } from '../drafts'
import type { CommandContext } from '../context'
import { AdminCliError, PostEditError } from '../errors'
import {
  formatCreatedPost,
  formatPostCreatePreview,
} from '../format'
import type { PromptRequest, PromptRunner } from '../prompt'
import { runPrompt } from '../prompt'
import { runSelect, type SelectRunner } from '../select'
import { relativePathIssue } from '../validation'
import { createAdminCliWorkflow } from '../workflow'
import type { EditorRunner } from './edit'
import { resolveEditor, runEditor } from './edit'

export interface CreatePostOptions extends DraftOptions {
  interactive?: boolean
  title?: string
  summary?: string
  tag?: string[]
  routePath?: string
  contentPath?: string
  contentFile?: string
  mediaType?: ManifestMediaType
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

const requireOption = <T extends string>(
  value: T | undefined,
  option: string,
): T => {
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
): Promise<ManifestMediaType> => {
  while (true) {
    const value = await prompt({
      message: 'Media type',
      defaultValue: 'text/markdown',
    })
    const parsed = ManifestMediaType.safeParse(value)
    if (parsed.success) return parsed.data
  }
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
  mediaType: ManifestMediaType,
): string => {
  if (path.posix.extname(routePath)) return routePath
  return `${routePath}${contentExtension[mediaType]}`
}

interface ResolvedCreateOptions {
  title: string
  summary: string
  tags: string[]
  routePath: string
  contentPath: string
  contentFile?: string
  mediaType: ManifestMediaType
  createdAt?: string
  editor?: string
}

const shouldCreateInteractively = (options: CreatePostOptions): boolean =>
  options.interactive === true
  || Object.entries(options).every(([name, value]) =>
    ['interactive', 'resumeDraft', 'ignoreDraft', 'draftOnly'].includes(name) || value === undefined)

const resolveCreateOptions = async (
  options: CreatePostOptions,
  prompt: PromptRunner,
  retained?: ArticleDraft,
): Promise<ResolvedCreateOptions> => {
  if (retained) {
    const draft = retained.draft
    return {
      title: options.title ?? (draft.title || await askRequired(prompt, { message: 'Title', style: 'title' })),
      summary: options.summary ?? draft.summary,
      tags: options.tag ?? [...new Set([...draft.tags, ...(retained.tag.trim() ? [retained.tag.trim()] : [])])],
      routePath: options.routePath ?? (draft.routePath || await askRelativePath(prompt, { message: 'Route path' })),
      contentPath: options.contentPath ?? (draft.contentPath || await askRelativePath(prompt, { message: 'Content path' })),
      mediaType: options.mediaType ?? draft.mediaType,
      contentFile: options.contentFile, createdAt: options.createdAt ?? retained.createdAt, editor: options.editor,
    }
  }
  if (! shouldCreateInteractively(options)) {
    return {
      title: requireOption(options.title, '--title'),
      summary: options.summary ?? '',
      tags: options.tag ?? [],
      routePath: requireOption(options.routePath, '--route-path'),
      contentPath: requireOption(options.contentPath, '--content-path'),
      contentFile: requireOption(options.contentFile, '--content-file'),
      mediaType: requireOption(options.mediaType, '--media-type'),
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
  select: SelectRunner = runSelect,
): Promise<void> => {
  const contextualPrompt: PromptRunner = request => prompt({
    ...request,
    color: request.color ?? context.color,
  })
  const key = draftKey()
  const { store, current, ignore } = await selectDraft(context, key, options, select)
  const resolved = await resolveCreateOptions(options, contextualPrompt, current?.value)
  if (shouldCreateInteractively(options) || current) {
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
        || contentExtension[resolved.mediaType]
      editedFile = path.join(editDir, `post${extension}`)
      await fs.writeFile(editedFile, current?.value.draft.text ?? '', {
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

    let result
    let pending = current
    try {
      const { title, summary, tags, routePath, contentPath, mediaType, createdAt } = resolved
      const dependencies = current?.value.draft.dependencies
      const typstPackages = mediaType === 'text/typst' ? current?.value.draft.typstPackages : undefined
      if (! ignore && (current || options.draftOnly || editedFile)) {
        pending = await store.write(key, { expected: current?.revision ?? null, value: {
          draft: { title, summary, tags, routePath, contentPath, mediaType, text, dependencies, typstPackages },
          tag: '', contentPathEdited: true, createdAt,
        } })
      }
      if (options.draftOnly) {
        context.write({ draft: pending }, `Draft saved: ${routePath}`)
        return
      }
      const admin = await openMutationAdmin(context, `albaz: create ${resolved.routePath}`)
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
        dependencies,
        typstPackages,
      })
    }
    catch (cause) {
      if (cause instanceof GitCommitError) {
        await clearSavedDraft(store, key, pending?.revision, context)
        throw cause
      }
      if (editedFile) {
        preserveEditedFile = true
        if (cause instanceof AdminCoreError && cause.code === 'draft_conflict') {
          throw new PostEditError(cause.code, cause.message, editedFile, { cause })
        }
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
    await clearSavedDraft(store, key, pending?.revision, context)
    context.write(
      result,
      formatCreatedPost(resolved.routePath, result, { color: context.color }),
    )
  }
  finally {
    if (editDir && ! preserveEditedFile) {
      await fs.rm(editDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
