import { openDraftStore } from '@albaz/admin-core'
import type { DraftKey } from '@albaz/schema'
import type { CommandContext } from './context'
import { AdminCliError } from './errors'
import type { SelectRunner } from './select'

export const clearSavedDraft = async (
  store: Awaited<ReturnType<typeof openDraftStore>>, key: DraftKey, revision: string | undefined, context: CommandContext,
) => {
  if (! revision) return
  try { await store.write(key, { expected: revision, value: null }) }
  catch { context.writeError('Post saved; the shared draft could not be cleared.\n') }
}

export interface DraftOptions {
  resumeDraft?: boolean
  ignoreDraft?: boolean
  draftOnly?: boolean
}

export const selectDraft = async (context: CommandContext, key: DraftKey, options: DraftOptions, select: SelectRunner) => {
  if (options.ignoreDraft && (options.resumeDraft || options.draftOnly)) {
    throw new AdminCliError('draft_options_conflict', 'Use --resume-draft or --draft-only without --ignore-draft')
  }
  const store = await openDraftStore(context.dataDir, context.draftDirectory)
  if (options.ignoreDraft) return { store, current: null, ignore: true }
  const current = await store.read(key)
  if (options.resumeDraft && ! current) throw new AdminCliError('draft_not_found', 'No shared draft to resume')
  if (current && ! options.resumeDraft) {
    const ignoreLabel = key.kind === 'new' ? 'Start fresh (keep draft)' : 'Edit saved version (keep draft)'
    const flagHint = options.draftOnly ? 'Use --resume-draft to continue' : 'Use --resume-draft to continue or --ignore-draft to leave it untouched'
    const needsChoice = () => new AdminCliError('draft_exists', `A shared draft already exists. ${flagHint}`)
    if (! context.isTTY || context.json) throw needsChoice()
    const choice = await select({
      message: 'A shared draft already exists',
      choices: [
        { value: 'resume', label: 'Continue draft' },
        ...(! options.draftOnly ? [{ value: 'ignore', label: ignoreLabel }] : []),
        { value: 'cancel', label: 'Cancel' },
      ],
      initialValue: 'cancel',
      color: context.color,
    }).catch(cause => {
      if (cause instanceof AdminCliError && cause.code === 'interactive_tty_required') throw needsChoice()
      throw cause
    })
    if (choice === 'cancel') throw new AdminCliError('interactive_cancelled', 'Draft selection cancelled', 130)
    if (choice === 'ignore') return { store, current: null, ignore: true }
  }
  return { store, current, ignore: false }
}
