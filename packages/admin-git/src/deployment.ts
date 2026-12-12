import type { DeploymentReport } from '@albaz/admin-core/models'
import { metadataDifferences } from '@albaz/admin-core'
import { GitAdapter } from './git'
import { GitPublishAdapter } from './publish'
import type { GitPublishOptions } from './publish'

/** Refine an HTTP comparison only when the versions can be placed in local Git history. */
export const addDeploymentDirections = async (report: DeploymentReport, git: GitAdapter, publication?: GitPublishOptions): Promise<DeploymentReport> => {
  const changed = report.posts.filter(entry => entry.deployment.state === 'changed')
  const onlineRevision = report.remoteManifestRevision
  if (! changed.length || ! onlineRevision) return report

  const { head, branch, upstream } = await git.status()
  if (! head) return report
  const local = await git.reader(head)
  const localManifest = await local.readManifest()
  if (localManifest.revision === onlineRevision) return report

  const tracking = await new GitPublishAdapter(git, publication).trackingRef(branch, upstream).catch(() => null)
  const trackedHead = tracking && await git.resolveRef(tracking).catch(() => null)
  const trackingAhead = trackedHead && await git.isAncestor(head, trackedHead)
  // Do not infer direction across a fork.
  if (trackedHead && ! trackingAhead && ! await git.isAncestor(trackedHead, head)) return report
  const [onlineCommit, ...otherMatches] = await git.findManifestRevisions(trackingAhead ? trackedHead : head, onlineRevision)
  // The same manifest may have been restored later; then it does not identify one version.
  if (! onlineCommit || onlineCommit === head || otherMatches.length) return report
  const direction = await git.isAncestor(onlineCommit, head) ? 'local-newer'
    : await git.isAncestor(head, onlineCommit) ? 'local-older' : undefined
  if (! direction) return report

  const online = await git.reader(onlineCommit)
  const onlineManifest = await online.readManifest()
  const localPosts = new Map(localManifest.manifest.posts.map(post => [post.id, post]))
  const onlinePosts = new Map(onlineManifest.manifest.posts.map(post => [post.id, post]))
  for (const { post, deployment } of changed) {
    const committed = localPosts.get(post.id)
    const deployed = onlinePosts.get(post.id)
    if (! committed || ! deployed || metadataDifferences(post, committed).length) continue
    const [localContent, onlineContent] = await Promise.all([
      local.readContent(committed.content.path).catch(() => null),
      online.readContent(deployed.content.path).catch(() => null),
    ])
    if (localContent?.revision === deployment.localRevision && onlineContent?.revision === deployment.remoteRevision) deployment.direction = direction
  }
  return report
}
