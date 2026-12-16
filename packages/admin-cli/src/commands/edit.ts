import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { AdminCoreError, openFileSystemAdmin, RevisionConflictError } from '@albaz/admin-core'
import { createTwoFilesPatch } from 'diff'
import { contentExtension, draftKey, metadataForDraft, type ManifestMediaType } from '@albaz/schema'
import { isDeepStrictEqual } from 'node:util'
import { GitCommitError, openMutationAdmin } from '../mutation'

import { loadUserConfig } from '../config'
import type { CommandContext } from '../context'
import { AdminCliError, PostEditError } from '../errors'
import { clearSavedDraft, selectDraft, type DraftOptions } from '../drafts'
import { formatMutation } from '../format'
import type { PagerRunner } from '../pager'
import { resolvePager, runPager } from '../pager'
import type { PostReference } from '../reference'
import { formatPostReference } from '../reference'
import { runSelect, type SelectRunner } from '../select'
import { createAdminCliWorkflow } from '../workflow'

type MediaType = ManifestMediaType

export interface EditPostOptions extends DraftOptions {
  editor?: string
  mediaType?: MediaType
  pager?: string | boolean
}

export type EditorRunner = (
  editor: string,
  filename: string,
) => Promise<void>

const defaultEditor = (): string =>
  process.platform === 'win32' ? 'notepad' : 'vi'

export const resolveEditor = (
  explicit?: string,
  configured?: string,
  env: NodeJS.ProcessEnv = process.env,
): string =>
  explicit?.trim()
  || env.ALBAZ_EDITOR?.trim()
  || configured?.trim()
  || env.VISUAL?.trim()
  || env.EDITOR?.trim()
  || defaultEditor()

export const runEditor: EditorRunner = async (editor, filename) => {
  const child = process.platform === 'win32'
    ? spawn(editor, [filename], {
        shell: true,
        stdio: 'inherit',
      })
    : spawn(process.env.SHELL || '/bin/sh', [
        '-c',
        `${editor} "$1"`,
        'albaz-editor',
        filename,
      ], {
        stdio: 'inherit',
      })

  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(new Error(
        signal
          ? `Editor terminated by signal ${signal}`
          : `Editor exited with code ${String(code)}`,
      ))
    })
  })
}

const extensionFor = (
  contentPath: string,
  mediaType: MediaType,
): string => {
  const extension = path.extname(contentPath)
  if (/^\.[a-zA-Z0-9]+$/.test(extension)) return extension
  return contentExtension[mediaType]
}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

export const editPost = async (
  context: CommandContext,
  reference: PostReference,
  options: EditPostOptions,
  editorRunner: EditorRunner = runEditor,
  pagerRunner: PagerRunner = runPager,
  select: SelectRunner = runSelect,
): Promise<void> => {
  const workflow = createAdminCliWorkflow(await openFileSystemAdmin({ dataDir: context.dataDir }))
  const saved = await workflow.getPost(reference)
  const key = draftKey(saved.post.id)
  const { store, current, ignore } = await selectDraft(context, key, options, select)
  const metadata = metadataForDraft(saved.post)
  const base = { metadata, contentRevision: saved.content.revision }
  const retained = current?.value
  if (current && ! isDeepStrictEqual(retained?.base, base) && ! options.draftOnly) {
    throw new AdminCliError('draft_conflict', 'The saved article changed after this draft was started. Review it in admin before saving.')
  }
  const draft = retained?.draft ?? { ...metadata, text: saved.content.text }
  const referenceText = formatPostReference(reference)
  const userConfig = await loadUserConfig()
  const editor = resolveEditor(options.editor, userConfig.editor)
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-edit-'))
  const editedFile = path.join(
    tempDir,
    `post${extensionFor(draft.contentPath, draft.mediaType)}`,
  )
  let preserveEditedFile = false

  try {
    await fs.writeFile(editedFile, draft.text, {
      encoding: 'utf8',
      mode: 0o600,
    })

    try {
      await editorRunner(editor, editedFile)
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

    let text: string
    try {
      text = await fs.readFile(editedFile, 'utf8')
    }
    catch (cause) {
      preserveEditedFile = true
      throw new PostEditError(
        'edited_file_unreadable',
        `Cannot read the edited copy: ${messageOf(cause)}`,
        editedFile,
        { cause },
      )
    }

    const mediaType = options.mediaType ?? draft.mediaType
    const value = { draft: { ...draft, text, mediaType }, base: retained ? retained.base : base,
      tag: retained?.tag ?? '', contentPathEdited: retained?.contentPathEdited ?? false }
    if (! current && ! options.draftOnly && text === saved.content.text && mediaType === metadata.mediaType) {
      const result = {
        manifestRevision: saved.manifestRevision,
        contentRevision: saved.content.revision,
        changes: [],
        diff: '',
      }
      context.write(
        result,
        formatMutation(`Post unchanged: ${referenceText}`, result, {
          color: context.color,
        }),
      )
      return
    }

    const diff = text === saved.content.text
      ? ''
      : createTwoFilesPatch(
          metadata.contentPath,
          metadata.contentPath,
          saved.content.text,
          text,
          'before',
          'after',
        )
    let result
    let pending = current
    try {
      if (! ignore) pending = await store.write(key, { expected: current?.revision ?? null, value })
      if (options.draftOnly) {
        context.write({ draft: pending }, `Draft saved: ${referenceText}`)
        return
      }
      const tags = value.tag.trim() && ! draft.tags.includes(value.tag.trim()) ? [...draft.tags, value.tag.trim()] : draft.tags
      const admin = await openMutationAdmin(context, `albaz: edit ${referenceText}`)
      result = await createAdminCliWorkflow(admin).commitPostUpdate(saved, {
        ...(draft.title !== metadata.title ? { title: draft.title } : {}),
        ...(draft.summary !== metadata.summary ? { summary: draft.summary } : {}),
        ...(! isDeepStrictEqual(tags, metadata.tags) ? { tags } : {}),
        ...(draft.routePath !== metadata.routePath ? { routePath: draft.routePath } : {}),
        ...(! isDeepStrictEqual(draft.dependencies ?? [], metadata.dependencies ?? []) ? { dependencies: draft.dependencies ?? [] } : {}),
        ...(! isDeepStrictEqual(draft.typstPackages ?? [], metadata.typstPackages ?? []) ? { typstPackages: draft.typstPackages ?? [] } : {}),
        ...(diff || mediaType !== metadata.mediaType ? { content: { text, mediaType } } : {}),
      })
    }
    catch (cause) {
      if (cause instanceof GitCommitError) {
        await clearSavedDraft(store, key, pending?.revision, context)
        throw cause
      }
      preserveEditedFile = true
      if (cause instanceof AdminCoreError && cause.code === 'draft_conflict') {
        throw new PostEditError(cause.code, cause.message, editedFile, { cause })
      }
      if (cause instanceof RevisionConflictError) {
        throw new PostEditError(
          'edit_conflict',
          'Post changed while the editor was open; current content was not overwritten',
          editedFile,
          { cause },
        )
      }
      throw new PostEditError(
        'edit_save_failed',
        `Cannot save the edited post: ${messageOf(cause)}`,
        editedFile,
        { cause },
      )
    }
    const output = { ...result, diff }
    await clearSavedDraft(store, key, pending?.revision, context)
    context.write(
      output,
      formatMutation(`Post updated: ${referenceText}`, result, {
        color: context.color,
      }),
    )
    if (! context.json && diff) {
      const pager = resolvePager(options.pager, userConfig.pager)
      const forcePager = typeof options.pager === 'string'
      if (pager && (context.isTTY || forcePager)) {
        try {
          await pagerRunner(pager, diff)
          return
        }
        catch {
          // The mutation already succeeded, so fall back to direct output.
        }
      }
      context.writeText(diff.endsWith('\n') ? diff : `${diff}\n`)
    }
  }
  finally {
    if (! preserveEditedFile) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
