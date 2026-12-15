import { startAdminServer } from '@albaz/admin-server'
import type { StartAdminServerOptions } from '@albaz/admin-server'
import { discoverDataEndpoint } from '@albaz/admin-core'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import serveStatic from 'serve-static'
import { version as cliVersion } from '../../package.json'
import { CliError } from '../errors'
import { createProjectConfigLoader } from '../config/loader'
import { projectConfigEditor } from '../config/editor'
import { logger } from '../utils/logger'
import { waitForServerShutdown } from '../utils/shutdown'

export interface Options {
  dataDir?: string
  configFile?: string
  port: number
  commit?: boolean
  message?: string
  json?: boolean
  dev?: boolean
}

const resolveFrontend = (dev: boolean): NonNullable<StartAdminServerOptions['createFrontend']> => {
  const require = createRequire(import.meta.url)
  let root: string
  try {
    root = path.dirname(require.resolve(dev ? '@albaz/admin-frontend/package.json' : '@albaz/admin-frontend/prebuilt'))
  }
  catch (cause) {
    throw new CliError('Cannot resolve admin frontend; build @albaz/admin-frontend first', 1, { cause })
  }
  if (! dev) return async () => ({ middleware: serveStatic(root, { index: ['index.html'], fallthrough: false, cacheControl: false }) })
  return async server => {
    const { createServer } = await import('vite')
    const vite = await createServer({
      root,
      // The dev launcher watches source imports; avoid tracking a generated config file that Vite immediately deletes.
      configLoader: 'runner',
      clearScreen: false,
      server: { middlewareMode: { server }, hmr: { server }, host: 'localhost' },
    })
    return { middleware: vite.middlewares, close: () => vite.close() }
  }
}

export async function startProjectAdminServer(options: Options, createFrontend?: StartAdminServerOptions['createFrontend']) {
  const sessionToken = options.dev ? process.env.ALBAZ_ADMIN_DEV_TOKEN : undefined
  if (sessionToken !== undefined && options.port === 0) {
    logger.fatal('Admin watch mode needs a fixed port; omit --port or choose a nonzero port.')
  }
  const loader = createProjectConfigLoader({ configFile: options.configFile })
  const config = await loader.load()
  const stateHome = process.env.XDG_STATE_HOME
  return startAdminServer({
    cliVersion,
    dataDir: options.dataDir ?? config.data.localDir ?? '.',
    draftDirectory: config.drafts?.directory,
    port: options.port,
    sessionToken,
    rememberSessions: {
      project: loader.source ?? path.resolve('albaz.config.yaml'),
      directory: path.join(stateHome && path.isAbsolute(stateHome) ? stateHome : path.join(homedir(), '.local/state'), 'albaz/admin-sessions'),
    },
    createFrontend,
    autoCommit: options.commit ?? (options.message !== undefined ? true : undefined),
    commitMessage: options.message,
    projectEditor: projectConfigEditor(loader),
    discoverDeployment: (site, signal) => discoverDataEndpoint(site, fetch, signal),
  })
}

export async function admin(options: Options, writeOutput: (text: string) => void): Promise<void> {
  const service = await startProjectAdminServer(options, resolveFrontend(options.dev ?? false))
  try {
    const launchUrl = `${service.url}/#/?token=${encodeURIComponent(service.token)}`
    writeOutput(options.json
      ? `${JSON.stringify({ url: service.url, token: service.token, launchUrl })}\n`
      : `Albaz Admin: ${launchUrl}\nOpen this URL in your browser. Press Ctrl-C to stop.\n`)
    await waitForServerShutdown(service)
  }
  finally {
    await service.close()
  }
}
