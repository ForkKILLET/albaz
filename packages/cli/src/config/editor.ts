import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { load as parseYaml } from 'js-yaml'
import { isMap, parseDocument } from 'yaml'
import { revisionOf } from '@albaz/admin-core'
import { HttpError } from '@albaz/admin-server'
import { ProjectConfig, type AdminProjectSettings, type AdminUpdateProject } from '@albaz/schema'
import type { ProjectConfigLoader } from './loader'

const changed = () => new HttpError(409, 'project_config_changed', 'Project configuration changed; reload it before saving')
const invalid = () => new HttpError(422, 'project_config_invalid', 'Project configuration is invalid')

const readFile = async (file: string) => {
  try { return await fs.readFile(file) }
  catch (cause) {
    if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'ENOENT') return null
    throw cause
  }
}

export const projectConfigEditor = (loader: ProjectConfigLoader, cwd = process.cwd()) => {
  // Pin the source selected at launch. Never accept a filesystem path from the browser.
  const source = loader.source
  const file = source ?? path.join(cwd, 'albaz.config.yaml')
  const ext = path.extname(file).toLowerCase()
  const writable = ['.yaml', '.yml', '.json'].includes(ext)
  let saving = false

  const read = async (): Promise<AdminProjectSettings> => {
    if (! writable) return { config: await loader.load(), revision: null, writable }
    const bytes = await readFile(file)
    const parsed = ProjectConfig.safeParse(bytes ? parse(bytes.toString('utf8')) : undefined)
    if (! parsed.success) throw invalid()
    return { config: parsed.data, revision: bytes && revisionOf(bytes), writable }
  }

  const parse = (text: string) => {
    try { return (ext === '.json' ? JSON.parse(text) : parseYaml(text)) as Record<string, unknown> | undefined }
    catch { throw invalid() }
  }

  const write = async ({ expectedRevision, ...patch }: AdminUpdateProject) => {
    if (! writable) throw new HttpError(409, 'project_config_read_only', 'Only YAML or JSON project configurations can be edited')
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
      if (! before.success) throw invalid()
      const next = { ...current }
      const sections = (['data', 'git', 'deployment', 'typst'] as const).filter(key =>
        patch[key] !== undefined && ! isDeepStrictEqual(before.data[key], patch[key] ?? undefined))
      if (! sections.length) return
      for (const key of sections) {
        if (patch[key] === null) delete next[key]
        else next[key] = patch[key]
      }
      const expected = ProjectConfig.parse(next)
      let output: string
      if (ext === '.json') output = JSON.stringify(next, null, 2) + '\n'
      else {
        const doc = parseDocument(text || '{}')
        if (doc.errors.length || doc.contents !== null && ! isMap(doc.contents)) throw invalid()
        for (const key of sections) {
          const value = patch[key]
          const existing = doc.get(key, true)
          if (! value) doc.delete(key)
          else if (isMap(existing)) {
            for (const item of existing.items.slice()) {
              const field = String(item.key)
              if (! Object.hasOwn(value, field)) doc.deleteIn([key, field])
            }
            for (const [field, entry] of Object.entries(value)) doc.setIn([key, field], entry)
          }
          else doc.set(key, value)
        }
        output = doc.toString()
      }
      const parsed = ProjectConfig.safeParse(parse(output))
      if (! parsed.success || ! isDeepStrictEqual(parsed.data, expected)) throw invalid()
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
