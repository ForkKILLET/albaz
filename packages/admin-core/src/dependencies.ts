import type { ManifestPostV1 } from '@albaz/schema'

export const postDependencyPaths = (post: ManifestPostV1) => (post.content.dependencies ?? []).map(entry => entry.path)

export const dependencyPaths = (posts: readonly ManifestPostV1[]) => [...new Set(posts.flatMap(postDependencyPaths))]
