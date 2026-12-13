import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { DraftRecord, DraftWrite, draftKeyName, type DraftKey } from '@albaz/schema'
import { withFileLock } from './adapters/filesystem/lock'
import { AdminCoreError } from './errors'

export const draftWorkspaceId = (dataRoot: string): string => createHash('sha256').update(dataRoot).digest('hex')
const missing = (cause: unknown) => cause instanceof Error && 'code' in cause && cause.code === 'ENOENT'
const canonicalPath = async (target: string): Promise<string> => {
  try { return await fs.realpath(target) }
  catch (cause) {
    if (! missing(cause)) throw cause
    return path.join(await canonicalPath(path.dirname(target)), path.basename(target))
  }
}

export const openDraftStore = async (dataDir: string, directory?: string) => {
  const dataRoot = await fs.realpath(dataDir)
  const stateHome = process.env.XDG_STATE_HOME
  const root = await canonicalPath(path.resolve(directory ?? path.join(
    stateHome && path.isAbsolute(stateHome) ? stateHome : path.join(homedir(), '.local/state'),
    'albaz', 'drafts', draftWorkspaceId(dataRoot),
  )))
  const relative = path.relative(dataRoot, root)
  if (relative === '' || (relative !== '..' && ! relative.startsWith(`..${path.sep}`) && ! path.isAbsolute(relative))) {
    throw new AdminCoreError('invalid_command', 'Draft storage must be outside the blog data directory')
  }

  const fileFor = (key: DraftKey) => path.join(root, draftWorkspaceId(draftKeyName(key)) + '.json')
  const read = async (file: string): Promise<DraftRecord | null> => {
    try { return DraftRecord.parse(JSON.parse(await fs.readFile(file, 'utf8'))) }
    catch (cause) { if (missing(cause)) return null; throw cause }
  }
  return {
    read: (key: DraftKey) => read(fileFor(key)),
    async keys(): Promise<DraftKey[]> {
      const entries = await fs.readdir(root).catch(cause => { if (missing(cause)) return []; throw cause })
      const drafts = await Promise.all(entries.filter(file => /^[a-f0-9]{64}\.json$/.test(file)).map(file => read(path.join(root, file))))
      return drafts.flatMap(record => record ? [record.key] : [])
    },
    async write(key: DraftKey, input: DraftWrite): Promise<DraftRecord | null> {
      const { expected, value } = DraftWrite.parse(input)
      await fs.mkdir(root, { recursive: true, mode: 0o700 })
      const file = fileFor(key)
      return withFileLock(file + '.lock', async () => {
        const current = await read(file)
        if ((current?.revision ?? null) !== expected) {
          throw new AdminCoreError('draft_conflict', 'The draft changed elsewhere. Reload it before writing.')
        }
        if (value === null) {
          if (current) await fs.unlink(file)
          return null
        }
        const record: DraftRecord = { version: 1, id: current?.id ?? randomUUID(), revision: randomUUID(), key, value }
        const temporary = file + '.' + record.revision + '.tmp'
        try {
          await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 })
          await fs.rename(temporary, file)
        }
        finally { await fs.rm(temporary, { force: true }) }
        return record
      }, 'draft')
    },
  }
}
