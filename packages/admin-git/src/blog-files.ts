export const blogSettingsMessage = 'albaz: update blog settings'
export const faviconMessage = 'albaz: update blog favicon'
export const localFavicon = (value?: string) => value && ! /^(?:https?:\/\/|\/)/i.test(value) ? value : undefined
