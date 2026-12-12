export const postLocation = (routePath: string, name: 'edit' | 'deployed-post' = 'edit') => ({
  name,
  params: { routePath: routePath.split('/') },
})
