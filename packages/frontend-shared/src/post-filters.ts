interface FilterablePost {
  title: string
  summary: string
  tags: readonly string[]
  route: { path: string }
  content: { path: string }
}

export const postTagChoices = (posts: readonly FilterablePost[], locale?: string) =>
  [...new Set(posts.flatMap(post => post.tags))].filter(tag => tag.trim()).sort((a, b) => a.localeCompare(b, locale))

export const filterPosts = <T extends FilterablePost>(posts: readonly T[], query: string, tags: readonly string[]): T[] => {
  const search = query.trim().toLocaleLowerCase()
  return posts.filter(post => tags.every(tag => post.tags.includes(tag)) && (! search
    || [post.title, post.summary, post.route.path, post.content.path, ...post.tags].some(value => value.toLocaleLowerCase().includes(search))))
}
