import type { ManifestPostV1 } from '@albaz/schema'
import type { DependencyDeploymentReport } from './models'
import type { BlogReader } from './repository'

export const postDependencyPaths = (post: ManifestPostV1) => (post.content.dependencies ?? []).map(entry => entry.path)

export const dependencyPaths = (posts: readonly ManifestPostV1[]) => [...new Set(posts.flatMap(postDependencyPaths))]

export const compareDependencies = async (local: BlogReader, remote: BlogReader, paths: readonly string[]): Promise<DependencyDeploymentReport> => {
  const issues: DependencyDeploymentReport['issues'] = []
  for (const path of paths) {
    try {
      const expected = await local.readDependencyRevision(path)
      if (expected === null) { issues.push({ path, state: 'local-missing' }); continue }
      const online = await remote.readDependencyRevision(path)
      if (online === null) issues.push({ path, state: 'missing' })
      else if (online !== expected) issues.push({ path, state: 'changed' })
    }
    catch { issues.push({ path, state: 'unknown' }) }
  }
  return { count: paths.length, issues }
}
