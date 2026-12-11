import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { BlogReader } from './repository'
import type { PublishAdapter, PublishPlan } from './adapters'
import type { BlogSnapshot } from './models'
import { AdminCoreError, InvalidCommandError } from './errors'
import { compareBlogs } from './deployment'
import { HttpBlogReader } from './adapters/http'
import type { AdminService } from './service'

/** Ensure the immutable publication snapshot is the validated local blog. */
export const validatePublicationSnapshot = async (local: BlogSnapshot, plan: PublishPlan): Promise<void> => {
  const prepared = await plan.reader.readManifest()
  if (! isDeepStrictEqual(local.manifest, prepared.manifest)) {
    throw new InvalidCommandError('Prepared manifest differs from local data; commit changes before publishing')
  }
  for (const post of prepared.manifest.posts) {
    const content = await plan.reader.readContent(post.content.path)
    if (content.revision !== post.content.revision) throw new InvalidCommandError(`Content in publication snapshot is not synchronized: ${post.content.path}`)
  }
}

export const preparePublication = async <Plan extends PublishPlan>(
  admin: AdminService,
  adapter: PublishAdapter<Plan>,
) => {
  const report = await admin.validate()
  if (! report.valid) throw new AdminCoreError('publish_validation_failed', 'Blog validation failed; run albaz validate before publishing')
  const status = await admin.getContentStatus()
  if (! status.clean) throw new AdminCoreError('publish_content_dirty', 'Content is not synchronized; run albaz sync before publishing')
  const local = await admin.getSnapshot()
  if (local.revision !== status.manifestRevision) throw new AdminCoreError('publish_content_dirty', 'Local manifest changed during validation')
  const plan = await adapter.plan()
  await validatePublicationSnapshot(local, plan)
  return { plan, warnings: report.issues.filter(issue => issue.severity === 'warning') }
}

export type ResolveDeploymentEndpoint = (signal?: AbortSignal) => string | undefined | Promise<string | undefined>

export type DeploymentComparison = Awaited<ReturnType<typeof compareBlogs>>

export interface PublicationConfirmation {
  state: 'confirmed' | 'pending' | 'unknown' | 'timeout' | 'not-configured'
  report?: DeploymentComparison
  message?: string
}

export const checkPublication = async (
  snapshot: BlogReader,
  remote: BlogReader,
): Promise<PublicationConfirmation> => {
  const report = await compareBlogs(snapshot, remote, { verify: true })
  if (report.error || report.posts.some(entry => entry.deployment.state === 'unknown')) {
    return { state: 'unknown', report }
  }
  return { state: report.manifestMatches && report.posts.every(entry => entry.deployment.state === 'published') ? 'confirmed' : 'pending', report }
}

export const createPublicationCheck = (snapshot: BlogReader, resolveEndpoint: ResolveDeploymentEndpoint) =>
  async (signal?: AbortSignal): Promise<PublicationConfirmation> => {
    try {
      const endpoint = await resolveEndpoint(signal)
      if (! endpoint) return { state: 'not-configured', message: 'No deployed data endpoint configured' }
      return await checkPublication(snapshot, new HttpBlogReader(endpoint, fetch, signal))
    }
    catch (cause) { return { state: 'unknown', message: cause instanceof Error ? cause.message : String(cause) } }
  }

export const waitForPublication = async (
  check: (signal: AbortSignal) => Promise<PublicationConfirmation>,
  timeoutMs: number,
  intervalMs = 3000,
): Promise<PublicationConfirmation> => {
  const deadline = Date.now() + timeoutMs
  const signal = AbortSignal.timeout(timeoutMs)
  let last: PublicationConfirmation
  do {
    last = await check(signal)
    if (last.state === 'confirmed') return last
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    await delay(Math.min(intervalMs, remaining))
  } while (Date.now() < deadline)
  return { ...last, state: 'timeout', message: 'Timed out waiting for the published snapshot to become available' }
}
