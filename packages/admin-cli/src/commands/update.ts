import fs from 'node:fs/promises'
import path from 'node:path'

import { openMutationAdmin } from '../mutation'
import type { PostSnapshot } from '@albaz/admin-core'
import { postUpdateCommitMessage } from '@albaz/admin-git'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import {
  formatMutation,
  formatUpdateCancelled,
} from '../format'
import type { PromptRequest, PromptRunner } from '../prompt'
import { runPrompt } from '../prompt'
import type { PostReference } from '../reference'
import { formatPostReference } from '../reference'
import type { SelectChoice, SelectRunner } from '../select'
import { runSelect } from '../select'
import { relativePathIssue } from '../validation'
import { createAdminCliWorkflow } from '../workflow'
import type { UpdatePostIntent } from '../workflow'

type MediaType = 'text/markdown' | 'text/html'

export interface UpdatePostOptions {
  interactive?: boolean
  title?: string
  summary?: string
  tag?: string[]
  clearTags?: boolean
  routePath?: string
  contentFile?: string
  mediaType?: MediaType
}

interface MetadataDraft {
  title: string
  summary: string
  tags: string[]
  routePath: string
  mediaType: MediaType
}

type MetadataAction =
  | 'cancel'
  | 'media-type'
  | 'route-path'
  | 'save'
  | 'summary'
  | 'tags'
  | 'title'

const messageOf = (value: string): string => value || 'none'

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

const shouldUpdateInteractively = (
  options: UpdatePostOptions,
): boolean => options.interactive === true || (
  options.title === undefined
  && options.summary === undefined
  && options.tag === undefined
  && options.clearTags !== true
  && options.routePath === undefined
  && options.contentFile === undefined
  && options.mediaType === undefined
)

const askRequired = async (
  prompt: PromptRunner,
  request: PromptRequest,
): Promise<string> => {
  while (true) {
    const value = (await prompt(request)).trim()
    if (value) return value
  }
}

const askRoutePath = async (
  prompt: PromptRunner,
  current: string,
): Promise<string> => {
  while (true) {
    const value = (await prompt({
      message: 'Route path',
      defaultValue: current,
      validate: relativePathIssue,
    })).trim()
    if (! relativePathIssue(value)) return value
  }
}

const metadataChoices = (
  draft: MetadataDraft,
): SelectChoice[] => [
  {
    value: 'title',
    label: 'Title',
    role: 'field',
    description: draft.title,
    descriptionStyle: 'title',
  },
  {
    value: 'summary',
    label: 'Summary',
    role: 'field',
    description: messageOf(draft.summary),
  },
  {
    value: 'tags',
    label: 'Tags',
    role: 'field',
    description: draft.tags.length ? draft.tags.join(', ') : 'none',
    descriptionStyle: 'tags',
  },
  {
    value: 'route-path',
    label: 'Route path',
    role: 'field',
    description: draft.routePath,
    descriptionStyle: 'route',
  },
  {
    value: 'media-type',
    label: 'Media type',
    role: 'field',
    description: draft.mediaType,
  },
  {
    value: 'save',
    label: 'Save changes',
  },
  {
    value: 'cancel',
    label: 'Cancel',
  },
]

const editMetadata = async (
  context: CommandContext,
  current: PostSnapshot,
  options: UpdatePostOptions,
  prompt: PromptRunner,
  select: SelectRunner,
): Promise<UpdatePostIntent['patch'] | null> => {
  const draft: MetadataDraft = {
    title: options.title ?? current.post.title,
    summary: options.summary ?? current.post.summary,
    tags: options.clearTags
      ? []
      : [...(options.tag ?? current.post.tags)],
    routePath: options.routePath ?? current.post.route.path,
    mediaType: options.mediaType ?? current.post.content.mediaType,
  }
  let initialValue: MetadataAction = 'title'

  while (true) {
    const action = await select({
      message: 'Edit post metadata',
      choices: metadataChoices(draft),
      initialValue,
      color: context.color,
    }) as MetadataAction
    initialValue = action

    switch (action) {
      case 'title':
        draft.title = await askRequired(prompt, {
          message: 'Title',
          defaultValue: draft.title,
          style: 'title',
        })
        break
      case 'summary':
        draft.summary = (await prompt({
          message: 'Summary (empty clears)',
        })).trim()
        break
      case 'tags':
        draft.tags = (await prompt({
          message: 'Tags (comma-separated; empty clears)',
        }))
          .split(',')
          .map(tag => tag.trim())
          .filter(Boolean)
        break
      case 'route-path':
        draft.routePath = await askRoutePath(prompt, draft.routePath)
        break
      case 'media-type':
        draft.mediaType = await select({
          message: 'Media type',
          choices: [
            { value: 'text/markdown', label: 'text/markdown' },
            { value: 'text/html', label: 'text/html' },
          ],
          initialValue: draft.mediaType,
          color: context.color,
        }) as MediaType
        break
      case 'save': {
        const patch: UpdatePostIntent['patch'] = {}
        if (draft.title !== current.post.title) patch.title = draft.title
        if (draft.summary !== current.post.summary) {
          patch.summary = draft.summary
        }
        if (draft.routePath !== current.post.route.path) {
          patch.routePath = draft.routePath
        }
        if (
          draft.tags.length !== current.post.tags.length
          || draft.tags.some((tag, index) => tag !== current.post.tags[index])
        ) {
          patch.tags = draft.tags
        }
        if (draft.mediaType !== current.post.content.mediaType) {
          patch.content = { mediaType: draft.mediaType }
        }
        return patch
      }
      case 'cancel':
        return null
    }
  }
}

export const updatePost = async (
  context: CommandContext,
  reference: PostReference,
  options: UpdatePostOptions,
  promptRunner: PromptRunner = runPrompt,
  selectRunner: SelectRunner = runSelect,
): Promise<void> => {
  const interactive = shouldUpdateInteractively(options)
  const contextualPrompt: PromptRunner = request => promptRunner({
    ...request,
    color: request.color ?? context.color,
  })
  const admin = await openMutationAdmin(context, postUpdateCommitMessage(reference.kind === 'id' ? { id: reference.value } : { routePath: reference.value }))
  const workflow = createAdminCliWorkflow(admin)
  const referenceText = formatPostReference(reference)
  let patch: UpdatePostIntent['patch'] = {}
  let interactiveSnapshot: PostSnapshot | undefined

  if (interactive) {
    const current = await workflow.getPost(reference)
    interactiveSnapshot = current
    const metadataPatch = await editMetadata(
      context,
      current,
      options,
      contextualPrompt,
      selectRunner,
    )
    if (metadataPatch === null) {
      context.write(
        { cancelled: true, reference },
        formatUpdateCancelled(referenceText, { color: context.color }),
      )
      return
    }
    patch = metadataPatch
  }
  else {
    if (options.title !== undefined) patch.title = options.title
    if (options.summary !== undefined) patch.summary = options.summary
    if (options.routePath !== undefined) patch.routePath = options.routePath
    if (options.clearTags) patch.tags = []
    else if (options.tag !== undefined) patch.tags = options.tag
  }

  if (options.contentFile !== undefined || options.mediaType !== undefined) {
    patch.content = {
      ...patch.content,
      ...(options.contentFile === undefined
        ? {}
        : { text: await readContentFile(options.contentFile) }),
      mediaType: options.mediaType ?? patch.content?.mediaType,
    }
  }

  if (! Object.keys(patch).length) {
    if (interactive) {
      const result = {
        manifestRevision: interactiveSnapshot!.manifestRevision,
        changes: [],
      }
      context.write(
        result,
        formatMutation(`Post unchanged: ${referenceText}`, result, {
          color: context.color,
        }),
      )
      return
    }
    throw new AdminCliError(
      'empty_patch',
      'At least one post update option is required',
    )
  }

  const result = interactiveSnapshot
    ? await workflow.commitPostUpdate(interactiveSnapshot, patch)
    : await workflow.updatePost({
        reference,
        patch,
      })
  context.write(
    result,
    formatMutation(`Post updated: ${referenceText}`, result, {
      color: context.color,
    }),
  )
}
