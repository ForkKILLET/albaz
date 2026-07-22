import fs from 'node:fs/promises'
import path from 'node:path'

import type Connect from 'connect'
import type { Plugin } from 'vite'

import {
  RUNTIME_CONFIG_PATH,
  RUNTIME_CONFIG_VERSION,
  RuntimeConfigV1 as RuntimeConfigV1Schema,
} from '@albaz/schema'
import type { RuntimeConfigV1 } from '@albaz/schema'
import { cleanUrl } from './utils'

export type RuntimeConfigProvider = () => RuntimeConfigV1 | Promise<RuntimeConfigV1>

export interface CreateRuntimeConfigOptions {
  dataEndpoint: string
  legacyBlogTitle?: string
}

export const createRuntimeConfig = ({
  dataEndpoint,
  legacyBlogTitle,
}: CreateRuntimeConfigOptions): RuntimeConfigV1 => RuntimeConfigV1Schema.parse({
  version: RUNTIME_CONFIG_VERSION,
  dataEndpoint,
  ...(legacyBlogTitle ? { legacyBlogTitle } : {}),
})

export const serializeRuntimeConfig = (runtimeConfig: RuntimeConfigV1): string =>
  `${JSON.stringify(RuntimeConfigV1Schema.parse(runtimeConfig), null, 2)}\n`

export const createRuntimeConfigMiddleware = (
  getRuntimeConfig: RuntimeConfigProvider,
): Connect.NextHandleFunction => async (req, res, next) => {
  if (res.writableEnded || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
  if (cleanUrl(req.url ?? '') !== `/${RUNTIME_CONFIG_PATH}`) return next()

  try {
    const body = serializeRuntimeConfig(await getRuntimeConfig())

    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Length', Buffer.byteLength(body))
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  catch (err) {
    next(err)
  }
}

export const runtimeConfigBuildAsset = (runtimeConfig: RuntimeConfigV1): Plugin => ({
  name: 'albaz:runtime-config-asset',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: RUNTIME_CONFIG_PATH,
      source: serializeRuntimeConfig(runtimeConfig),
    })
  },
})

export const writeRuntimeConfig = async (
  distDir: string,
  runtimeConfig: RuntimeConfigV1,
): Promise<string> => {
  const runtimeConfigPath = path.resolve(distDir, RUNTIME_CONFIG_PATH)
  await fs.mkdir(path.dirname(runtimeConfigPath), { recursive: true })
  await fs.writeFile(runtimeConfigPath, serializeRuntimeConfig(runtimeConfig), 'utf8')
  return runtimeConfigPath
}
