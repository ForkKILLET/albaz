import { openFileSystemAdmin } from '@albaz/admin-core'
import { openMutationAdmin } from '../mutation'
import { createTwoFilesPatch } from 'diff'
import type { CommandContext } from '../context'
import type { PostReference } from '../reference'
import { createAdminCliWorkflow } from '../workflow'
import { formatMutation } from '../format'
import { loadUserConfig } from '../config'
import { resolvePager, runPager, type PagerRunner } from '../pager'

export const movePost = async (context: CommandContext, reference: PostReference, options: { to: string, dryRun?: boolean, pager?: string | boolean }, pagerRunner: PagerRunner = runPager): Promise<void> => {
  const admin = options.dryRun
    ? await openFileSystemAdmin({ dataDir: context.dataDir })
    : await openMutationAdmin(context, `albaz: move ${reference.value} to ${options.to}`)
  const snapshot = await createAdminCliWorkflow(admin).getPost(reference)
  const plan = await admin.planPostContentMove(snapshot.post.id, options.to)
  const diff = plan.affectedPosts.map(post => createTwoFilesPatch(post.contentPath, post.destinationPath, post.before, post.after)).join('\n')
  const result = options.dryRun ? { manifestRevision: plan.manifestRevision, changes: plan.changes, plan } : await admin.movePostContent(plan)
  const summary = formatMutation(`${options.dryRun ? 'Would move' : 'Moved'}: ${plan.sourcePath} → ${plan.destinationPath}\nUpdated links: ${plan.affectedPosts.reduce((sum, post) => sum + post.rewrittenLinks, 0)}\n${plan.warnings.join('\n')}`, result, { color: context.color })
  context.write({ ...result, dryRun: !! options.dryRun, diff }, summary)
  if (context.json || ! diff) return
  if (options.pager !== false && (context.isTTY || typeof options.pager === 'string')) {
    const pager = resolvePager(options.pager, (await loadUserConfig()).pager)
    if (pager) {
      try { await pagerRunner(pager, diff); return }
      catch { /* The move has already completed; print the diff directly. */ }
    }
  }
  context.writeText(diff)
}
