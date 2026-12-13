import {
  openFileSystemAdmin, createPublicationCheck, waitForPublication, preparePublication,
} from '@albaz/admin-core'
import type { PublicationConfirmation, ResolveDeploymentEndpoint } from '@albaz/admin-core'
import { GitAdapter, GitPublishAdapter } from '@albaz/admin-git'
import type { GitPublishPlan } from '@albaz/admin-git'
import pc from 'picocolors'

import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'

export interface PublishConfiguration {
  using: 'git'
  remote?: string
  branch?: string
}

interface PublishOptions {
  using?: 'git'
  remote?: string
  branch?: string
  endpoint?: string
  dryRun?: boolean
  wait?: boolean
  timeout: string
}

const describeConfirmation = (confirmation: PublicationConfirmation): string => {
  const report = confirmation.report
  return [
    `Deployment: ${confirmation.state}`,
    ...(report ? ['published', 'changed', 'unpublished', 'remote-only', 'unknown'].map(state => `  ${report.posts.filter(entry => entry.deployment.state === state).length} ${state}`) : []),
    ...(report && ! report.manifestMatches ? ['  Manifest differs from the prepared snapshot'] : []),
    ...(report?.error ? [`  ${report.error}`] : []),
    ...(confirmation.dependencies ? [
      `  Article dependencies: ${confirmation.dependencies.count - confirmation.dependencies.issues.length}/${confirmation.dependencies.count} match`,
      ...confirmation.dependencies.issues.map(issue => `    ${issue.path}: ${issue.state}`),
    ] : []),
    ...(confirmation.message ? [`  ${confirmation.message}`] : []),
  ].join('\n')
}

const describePlan = (plan: GitPublishPlan, color: boolean): string => {
  const colors = pc.createColors(color)
  return [
    `Publish to ${colors.blue(plan.target)}`,
    `Revision: ${colors.dim(plan.revision)}`,
    `Commits: ${plan.commits.length}`,
    ...plan.commits.map(commit => `  ${colors.yellow(commit.hash.slice(0, 12))} ${commit.subject}`),
  ].join('\n')
}

export const publishBlog = async (
  context: CommandContext,
  options: PublishOptions,
  config: PublishConfiguration | undefined,
  resolveEndpoint: ResolveDeploymentEndpoint,
): Promise<void> => {
  if ((options.using ?? config?.using) !== 'git') {
    throw new AdminCliError('publish_method_required', 'Configure deployment.using: git or specify --using git')
  }
  const timeout = Number(options.timeout) * 1000
  if (! Number.isSafeInteger(timeout) || timeout < 1 || timeout > 2_147_483_647) throw new AdminCliError('publish_timeout_invalid', 'Timeout must be a positive number of seconds')
  if (options.dryRun && options.wait) throw new AdminCliError('publish_option_conflict', '--dry-run cannot be combined with --wait')

  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const repository = await GitAdapter.open(context.dataDir)
  const adapter = new GitPublishAdapter(repository, { remote: options.remote ?? config?.remote, branch: options.branch ?? config?.branch })
  const { plan, warnings } = await preparePublication(admin, adapter)
  const { reader, ...preview } = plan
  const summary = describePlan(plan, context.color)
  const warningText = warnings.length ? `\nWarnings:\n${warnings.map(issue => `  ${issue.message}`).join('\n')}` : ''

  // Query the online site before and after pushing, but pin the local side to plan.reader.
  const check = createPublicationCheck(reader, signal => options.endpoint ?? resolveEndpoint(signal))
  const before = await check(AbortSignal.timeout(15_000))
  if (options.dryRun) {
    context.write({ dryRun: true, plan: preview, warnings, deployment: before }, `${summary}${warningText}\n\n${describeConfirmation(before)}\n\nDry run: nothing pushed`)
    return
  }
  if (options.wait && before.state === 'not-configured') throw new AdminCliError('publish_endpoint_required', '--wait requires a deployed data endpoint')
  if (! context.json) context.writeError(`${summary}${warningText}\n\n${describeConfirmation(before)}\n\n`)
  const result = await adapter.publish(plan)
  if (! context.json) context.writeError(result.state === 'published' ? 'Git push completed\n' : 'Git branch already published\n')
  const deployment = options.wait ? await waitForPublication(check, timeout) : await check(AbortSignal.timeout(15_000))
  context.write({ dryRun: false, plan: preview, ...result, warnings, deployment }, `${result.state === 'published' ? 'Published' : 'Already published'}: ${result.target}\nRevision: ${result.revision}\n\n${describeConfirmation(deployment)}`)
  if (deployment.state === 'timeout') throw new AdminCliError('publish_wait_timeout', 'Git publication succeeded, but online deployment was not confirmed before timeout', 2)
}
