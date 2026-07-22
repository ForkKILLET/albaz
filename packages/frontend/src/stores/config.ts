import { RUNTIME_CONFIG_PATH, RuntimeConfigV1 } from '@albaz/schema'

import { HttpError } from '#util/errors'

export const RUNTIME_CONFIG_URL = `./${RUNTIME_CONFIG_PATH}`

export const loadRuntimeConfig = async (): Promise<RuntimeConfigV1> => {
  const response = await fetch(RUNTIME_CONFIG_URL)
  if (! response.ok) {
    throw new HttpError(RUNTIME_CONFIG_URL, response.status, response.statusText)
  }
  return RuntimeConfigV1.parse(await response.json())
}
