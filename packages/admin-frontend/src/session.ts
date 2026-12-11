const sessionKey = 'albaz.admin.token'

/** Extract the launch token before Vue Router initializes. Never send it in a URL request. */
export const readSession = (url: URL, storage: Pick<Storage, 'getItem' | 'setItem'>) => {
  const fragment = url.hash.slice(1)
  const separator = fragment.indexOf('?')
  const route = separator === -1 ? fragment : fragment.slice(0, separator)
  const params = new URLSearchParams(separator === -1 ? '' : fragment.slice(separator + 1))
  const token = params.get('token')
  if (token) storage.setItem(sessionKey, token)
  params.delete('token')
  const query = params.toString()
  const cleanUrl = new URL(url)
  cleanUrl.hash = route + (query ? '?' + query : '')
  return { token: token || storage.getItem(sessionKey) || '', cleanUrl }
}

export const saveSession = (token: string) => sessionStorage.setItem(sessionKey, token)
export const clearSession = () => sessionStorage.removeItem(sessionKey)
