export interface DataManifestTemplateValues {
  blogName: string
  now: string
}

export const renderDataManifestTemplate = (
  template: string,
  { blogName, now }: DataManifestTemplateValues,
): string => template
  .replaceAll(JSON.stringify('__BLOG_NAME__'), JSON.stringify(blogName))
  .replaceAll(JSON.stringify('__NOW__'), JSON.stringify(now))
