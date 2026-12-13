import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { BlogReader } from './repository'
import type { PublishAdapter, PublishPlan } from './adapters'
import type { BlogSnapshot, PublicationConfirmation } from './models'
import { AdminCoreError, InvalidCommandError } from './errors'
import { compareBlogs } from './deployment'
import { HttpBlogReader } from './adapters/http'
import type { AdminService } from './service'
import { dependencyPaths } from './dependencies'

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
  const dependencies = new Map<string, string>()
  const unavailable: string[] = []
  for (const path of dependencyPaths(local.manifest.posts)) {
    const revision = await admin.repository.readDependencyRevision(path).catch(() => null)
    if (revision === null) unavailable.push(path)
    else dependencies.set(path, revision)
  }
  if (unavailable.length) throw new AdminCoreError('publish_dependency_unavailable', `Restore missing or unreadable article dependencies before publishing:\n${unavailable.join('\n')}`)
  const plan = await adapter.plan()
  await validatePublicationSnapshot(local, plan)
  const uncommitted: string[] = []
  for (const [path, revision] of dependencies) {
    if (await plan.reader.readDependencyRevision(path) !== revision) uncommitted.push(path)
  }
  if (uncommitted.length) throw new AdminCoreError('publish_dependency_uncommitted', `Commit these article dependencies before publishing:\n${uncommitted.join('\n')}`)
  return { plan, warnings: report.issues.filter(issue => issue.severity === 'warning') }
}

export type ResolveDeploymentEndpoint = (signal?: AbortSignal) => string | undefined | Promise<string | undefined>

export type DeploymentComparison = Awaited<ReturnType<typeof compareBlogs>>

export type { PublicationConfirmation } from './models'

export const checkPublication = async (
  snapshot: BlogReader,
  remote: BlogReader,
): Promise<PublicationConfirmation> => {
  const report = await compareBlogs(snapshot, remote, { verify: true })
  if (report.error || report.posts.some(entry => entry.deployment.state === 'unknown')) {
    return { state: 'unknown', report }
  }
  if (! report.manifestMatches || report.posts.some(entry => entry.deployment.state !== 'published')) return { state: 'pending', report }
  const paths = dependencyPaths(report.posts.map(entry => entry.post))
  if (! paths.length) return { state: 'confirmed', report }
  const issues: NonNullable<PublicationConfirmation['dependencies']>['issues'] = []
  for (const path of paths) {
    try {
      const expected = await snapshot.readDependencyRevision(path)
      const actual = await remote.readDependencyRevision(path)
      if (expected === null) issues.push({ path, state: 'unknown' })
      else if (actual === null) issues.push({ path, state: 'missing' })
      else if (actual !== expected) issues.push({ path, state: 'changed' })
    }
    catch { issues.push({ path, state: 'unknown' }) }
  }
  const state = issues.some(issue => issue.state === 'unknown') ? 'unknown' : issues.length ? 'pending' : 'confirmed'
  return { state, report, dependencies: { count: paths.length, issues } }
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
