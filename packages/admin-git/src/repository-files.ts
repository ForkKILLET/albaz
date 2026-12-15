import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { revisionOf, withWriteLock } from '@albaz/admin-core'
import { ManifestRelativePath, type RepositoryFile, type WriteRepositoryFile } from '@albaz/schema'
import { isRepositoryFile } from './blog-files'
import { GitAdapterError } from './errors'
import type { GitAdapter } from './git'

const invalid = () => new GitAdapterError('git_path_invalid', 'Expected a managed file in an existing data directory')
const missing = (cause: unknown) => cause instanceof Error && 'code' in cause && cause.code === 'ENOENT'

export const repositoryTarget = async (adapter: GitAdapter, file: string) => {
  if (! isRepositoryFile(file)) throw invalid()
  let dir = adapter.dataRoot
  for (const part of file.split('/').slice(0, -1)) {
    dir = path.join(dir, part)
    if (! (await fs.lstat(dir).catch(cause => { if (missing(cause)) throw invalid(); throw cause })).isDirectory()) throw invalid()
    try { await fs.lstat(path.join(dir, '.git')); throw invalid() }
    catch (cause) { if (! missing(cause)) throw cause }
  }
  const target = path.join(dir, path.basename(file))
  const stat = await fs.lstat(target).catch(cause => { if (missing(cause)) return; throw cause })
  if (stat && ! stat.isFile()) throw invalid()
  return { target, stat }
}

export const listRepositoryFiles = async (adapter: GitAdapter, candidates?: string[]) => {
  const paths: string[] = []
  const directories: string[] = []
  const queue = ['']
  for (const dir of queue) {
    const entries = await fs.readdir(path.join(adapter.dataRoot, dir), { withFileTypes: true })
    if (dir && entries.some(entry => entry.name === '.git')) continue
    directories.push(dir)
    for (const entry of entries) {
      const file = path.posix.join(dir, entry.name)
      if (candidates && entry.isFile() && ManifestRelativePath.safeParse(file).success) candidates.push(file)
      if (entry.isFile() && isRepositoryFile(file)) paths.push(file)
      if (entry.isDirectory() && entry.name.toLowerCase() !== '.git' && isRepositoryFile(file + '/.gitignore')) queue.push(file)
    }
  }
  return { paths, directories }
}

export const decodeRepositoryText = (bytes: Buffer) => {
  const text = bytes.toString('utf8')
  if (text.includes('\0') || ! Buffer.from(text).equals(bytes)) throw new GitAdapterError('git_file_encoding', 'Expected UTF-8 text')
  return text
}
const readDisk = async (adapter: GitAdapter, file: string) => {
  const { target, stat } = await repositoryTarget(adapter, file)
  const text = stat ? decodeRepositoryText(await fs.readFile(target)) : ''
  return { target, stat, text, revision: stat ? revisionOf(text) : null }
}

export const readRepositoryFile = async (adapter: GitAdapter, file: string): Promise<RepositoryFile> => {
  const status = await adapter.status()
  const files = status.files.filter(entry => entry.path === file)
  const { text, revision } = await readDisk(adapter, file)
  const [pending] = (await adapter.pendingCommit({ ...status, files }, new Set(), '')).files
  let blocked: RepositoryFile['blocked'] = pending?.blocked
  if (! pending) {
    try { await adapter.assertFilePath(file) }
    catch (cause) {
      if (! (cause instanceof GitAdapterError) || cause.code !== 'git_ignored_path') throw cause
      blocked = 'ignored'
    }
  }
  if ((await readDisk(adapter, file)).revision !== revision) throw conflict()
  return { path: file, text, revision, branch: status.branch, commitRevision: pending?.revision,
    staging: pending?.staging, blocked }
}

const conflict = () => new GitAdapterError('git_file_changed', 'File changed on disk. Compare it before saving.')
export const saveRepositoryFile = (adapter: GitAdapter, file: string, input: WriteRepositoryFile) =>
  withWriteLock(adapter.dataRoot, async () => {
    const { target, stat, revision } = await readDisk(adapter, file)
    if (revision !== input.expected) throw conflict()
    const text = decodeRepositoryText(Buffer.from(input.text))
    const temp = target + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temp, text, { flag: 'wx', mode: stat?.mode ?? 0o644 })
      if ((await readDisk(adapter, file)).revision !== revision) throw conflict()
      if (stat) await fs.rename(temp, target)
      else await fs.link(temp, target)
    }
    finally { await fs.rm(temp, { force: true }) }
    const saved = await readRepositoryFile(adapter, file)
    if (saved.revision !== revisionOf(text)) throw conflict()
    return saved
  })
