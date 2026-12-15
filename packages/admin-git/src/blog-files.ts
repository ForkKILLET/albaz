import { ManifestRelativePath } from '@albaz/schema'

export const blogSettingsMessage = 'albaz: update blog settings'
export const faviconMessage = 'albaz: update blog favicon'
export const assetMessage = (path: string, favicon: boolean) => favicon ? faviconMessage : `albaz: update ${path}`
export const localFavicon = (value?: string) => value && ! /^(?:https?:\/\/|\/)/i.test(value) ? value : undefined

export const isRepositoryFile = (file: string) =>
  (file === '.gitignore' || file.endsWith('/.gitignore')) && ManifestRelativePath.safeParse(file).success
  && ! file.split('/').some(part => part.toLowerCase() === '.git')
