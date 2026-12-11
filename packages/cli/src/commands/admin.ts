import { startAdminServer } from '@albaz/admin-server'
import { discoverDataEndpoint } from '@albaz/admin-core'
import { createProjectConfigLoader } from '../config/loader'
import { waitForServerShutdown } from '../utils/shutdown'

export interface Options {
  dataDir?: string
  configFile?: string
  port: number
  commit?: boolean
  message?: string
  json?: boolean
}

export async function startProjectAdminServer(options: Options) {
  const config = await createProjectConfigLoader({ configFile: options.configFile }).load()
  const endpoint = /^https?:\/\//i.test(config.data.endpoint) ? config.data.endpoint : undefined
  const site = config.deployment?.site
  return startAdminServer({
    dataDir: options.dataDir ?? config.data.localDir ?? '.',
    port: options.port,
    autoCommit: options.commit ?? (options.message !== undefined || config.git?.autoCommit === true),
    commitMessage: options.message,
    resolveDeployment: site
      ? signal => discoverDataEndpoint(site, fetch, signal)
      : endpoint ? () => endpoint : undefined,
    publication: config.deployment && 'using' in config.deployment ? config.deployment : undefined,
  })
}

export async function admin(options: Options, writeOutput: (text: string) => void): Promise<void> {
  const service = await startProjectAdminServer(options)
  try {
    writeOutput(options.json
      ? `${JSON.stringify({ url: service.url, token: service.token })}\n`
      : `Admin API: ${service.url}/api/v1\nSession token: ${service.token}\nPress Ctrl-C to stop.\n`)
    await waitForServerShutdown(service)
  }
  finally {
    await service.close()
  }
}
