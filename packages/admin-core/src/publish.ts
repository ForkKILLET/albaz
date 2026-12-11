import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { BlogReader } from './repository'
import type { PublishPlan } from './adapters'
import type { BlogSnapshot } from './models'
import { InvalidCommandError } from './errors'
import { compareBlogs } from './deployment'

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
