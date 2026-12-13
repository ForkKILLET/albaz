import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  RevisionConflictError,
} from '@albaz/admin-core'
import { createTwoFilesPatch } from 'diff'
import { contentExtension, type ManifestMediaType } from '@albaz/schema'
import { GitCommitError, openMutationAdmin } from '../mutation'

import { loadUserConfig } from '../config'
import type { CommandContext } from '../context'
import { PostEditError } from '../errors'
import { formatMutation } from '../format'
import type { PagerRunner } from '../pager'
import { resolvePager, runPager } from '../pager'
import type { PostReference } from '../reference'
import { formatPostReference } from '../reference'
import { createAdminCliWorkflow } from '../workflow'

type MediaType = ManifestMediaType

export interface EditPostOptions {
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
): Promise<void> => {
  const admin = await openMutationAdmin(context, `albaz: edit ${formatPostReference(reference)}`)
  const workflow = createAdminCliWorkflow(admin)
  const session = await workflow.beginPostEdit(reference)
  const referenceText = formatPostReference(reference)
  const userConfig = await loadUserConfig()
  const editor = resolveEditor(options.editor, userConfig.editor)
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-edit-'))
  const editedFile = path.join(
    tempDir,
    `post${extensionFor(session.contentPath, session.mediaType)}`,
  )
  let preserveEditedFile = false

  try {
    await fs.writeFile(editedFile, session.text, {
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

    const mediaType = options.mediaType ?? session.mediaType
    if (text === session.text && mediaType === session.mediaType) {
      const result = {
        manifestRevision: session.manifestRevision,
        contentRevision: session.contentRevision,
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

    const diff = text === session.text
      ? ''
      : createTwoFilesPatch(
          session.contentPath,
          session.contentPath,
          session.text,
          text,
          'before',
          'after',
        )
    let result
    try {
      result = await workflow.commitPostEdit(session, {
        text,
        mediaType,
      })
    }
    catch (cause) {
      if (cause instanceof GitCommitError) throw cause
      preserveEditedFile = true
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
