export const postLocation = (routePath: string) => ({
  name: 'edit',
  params: { routePath: routePath.split('/') },
})
