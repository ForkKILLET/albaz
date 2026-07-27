export interface PostSelectorCompletion {
  routePath: string
  title: string
}

export const listPostSelectorCompletions = async (
  dataDir: string,
): Promise<PostSelectorCompletion[]> => {
  const { openFileSystemAdmin } = await import('@albaz/admin-core')
  const snapshot = await (await openFileSystemAdmin({ dataDir })).getSnapshot()

  return snapshot.manifest.posts.map(post => ({
    routePath: post.route.path,
    title: post.title,
  }))
}
