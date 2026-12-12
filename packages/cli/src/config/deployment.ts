import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { load as parseYaml } from 'js-yaml'
import { isMap, parseDocument } from 'yaml'
import { revisionOf } from '@albaz/admin-core'
import { HttpError } from '@albaz/admin-server'
import type { AdminDeploymentSettings, AdminUpdateDeployment } from '@albaz/schema'
import { ProjectConfig } from './schema'
import type { ProjectConfigLoader } from './loader'

const changed = () => new HttpError(409, 'deployment_config_changed', 'Project configuration changed; reload it before saving')

const readFile = async (file: string) => {
  try { return await fs.readFile(file) }
  catch (cause) {
    if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'ENOENT') return null
    throw cause
  }
}

export const deploymentConfigEditor = (loader: ProjectConfigLoader, cwd = process.cwd()) => {
  // Pin the source selected at launch. Never accept a filesystem path from the browser.
  const source = loader.source
  const file = source ?? path.join(cwd, 'albaz.config.yaml')
  const ext = path.extname(file).toLowerCase()
  const writable = ['.yaml', '.yml', '.json'].includes(ext)
  let saving = false

  const read = async (): Promise<AdminDeploymentSettings> => {
    if (! writable) return { deployment: (await loader.load()).deployment ?? null, revision: null, file: path.relative(cwd, file), writable }
    const bytes = await readFile(file)
    const parsed = ProjectConfig.safeParse(bytes ? parse(bytes.toString('utf8')) : undefined)
    if (! parsed.success) throw new HttpError(422, 'deployment_config_invalid', 'Project configuration is invalid')
    return { deployment: parsed.data.deployment ?? null, revision: bytes && revisionOf(bytes), file: path.relative(cwd, file), writable }
  }

  const parse = (text: string) => {
    try { return (ext === '.json' ? JSON.parse(text) : parseYaml(text)) as Record<string, unknown> | undefined }
    catch { throw new HttpError(422, 'deployment_config_invalid', 'Project configuration is invalid') }
  }

  const write = async ({ expectedRevision, deployment }: AdminUpdateDeployment) => {
    if (! writable) throw new HttpError(409, 'deployment_config_read_only', 'Only YAML or JSON project configurations can be edited')
    if (saving) throw changed()
    saving = true
    try {
      const target = await fs.realpath(file).catch(cause => {
        if (cause.code === 'ENOENT' && expectedRevision === null) return file
        if (cause.code === 'ENOENT') throw changed()
        throw cause
      })
      const bytes = await readFile(file)
      if ((bytes && revisionOf(bytes)) !== expectedRevision) throw changed()
      const text = bytes?.toString('utf8') ?? ''
      const current = (bytes ? parse(text) : undefined) ?? {}
      const before = ProjectConfig.safeParse(current)
      if (! before.success) throw new HttpError(422, 'deployment_config_invalid', 'Project configuration is invalid')
      if (isDeepStrictEqual(before.data.deployment ?? null, deployment)) return
      const next = { ...current }
      if (deployment) next.deployment = deployment
      else delete next.deployment
      let output: string
      if (ext === '.json') output = JSON.stringify(next, null, 2) + '\n'
      else {
        const doc = parseDocument(text || '{}')
        if (doc.errors.length || doc.contents !== null && ! isMap(doc.contents)) throw new HttpError(422, 'deployment_config_invalid', 'Project configuration is invalid')
        if (deployment) {
          if (isMap(doc.get('deployment', true))) {
            for (const key of ['using', 'site', 'remote', 'branch'] as const) {
              if (key in deployment) doc.setIn(['deployment', key], Reflect.get(deployment, key))
              else doc.deleteIn(['deployment', key])
            }
          }
          else doc.set('deployment', deployment)
        }
        else doc.delete('deployment')
        output = doc.toString()
      }
      const parsed = ProjectConfig.safeParse(parse(output))
      if (! parsed.success || ! isDeepStrictEqual(parsed.data.data, before.data.data) || ! isDeepStrictEqual(parsed.data.git, before.data.git)) {
        throw new HttpError(422, 'deployment_config_invalid', 'Deployment settings cannot be changed without affecting other configuration')
      }
      if (text === output) return
      const temporary = path.join(path.dirname(target), `.albaz-config-${randomUUID()}.tmp`)
      const mode = bytes ? (await fs.stat(target)).mode & 0o777 : 0o600
      try {
        await fs.writeFile(temporary, output, { flag: 'wx', mode })
        if (bytes) {
          const latest = await readFile(file)
          if (! latest?.equals(bytes) || await fs.realpath(file) !== target) throw changed()
          await fs.rename(temporary, target)
        }
        else {
          // Do not overwrite a file created after the first read.
          await fs.link(temporary, target).catch(cause => { if (cause.code === 'EEXIST') throw changed(); throw cause })
        }
      }
      finally { await fs.rm(temporary, { force: true }) }
    }
    finally { saving = false }
  }
  return { read, write }
}
