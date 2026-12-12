const sessionKey = 'albaz.admin.token'

/** Extract the launch token before Vue Router initializes. Never send it in a URL request. */
export const readSession = (url: URL, storage: Pick<Storage, 'getItem'>) => {
  const fragment = url.hash.slice(1)
  const separator = fragment.indexOf('?')
  const route = separator === -1 ? fragment : fragment.slice(0, separator)
  const params = new URLSearchParams(separator === -1 ? '' : fragment.slice(separator + 1))
  const token = params.get('token')
  params.delete('token')
  const query = params.toString()
  const cleanUrl = new URL(url)
  cleanUrl.hash = route + (query ? '?' + query : '')
  return { token: token || storage.getItem(sessionKey) || '', cleanUrl }
}

export const saveSession = (token: string) => sessionStorage.setItem(sessionKey, token)
export const clearSession = () => sessionStorage.removeItem(sessionKey)

const rememberedKey = (scope: string) => `albaz.admin.remembered.${scope}`
export const getRemembered = (scope: string) => localStorage.getItem(rememberedKey(scope))
export const saveRemembered = (scope: string, token: string) => localStorage.setItem(rememberedKey(scope), token)
export const clearRemembered = (scope: string) => localStorage.removeItem(rememberedKey(scope))
