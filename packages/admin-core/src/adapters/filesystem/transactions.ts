import { randomUUID } from 'node:crypto'
import type { Dirent } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

import { MANIFEST_PATH, ManifestRelativePath } from '@albaz/schema'

import {
  ContentAlreadyExistsError,
  InvalidCommandError,
  MutationFailedError,
  RevisionConflictError,
  TransactionRecoveryError,
} from '../../errors'
import type { FileChange, MutationResult, RepositoryMutation } from '../../models'
import { revisionOf } from '../../revision'
import { resolveDataPathForWrite, resolveExistingDataPath } from './paths'

export const TRANSACTIONS_PATH = '@albaz/.transactions'

interface JournalResource {
  path: string
  stagedPath: string
  expectedRevision: string
  nextRevision: string
}

interface JournalContentResource {
  path: string
  stagedPath: string
  backupPath?: string
  expectedRevision: string | null
  nextRevision: string | null
  operation: 'create' | 'update' | 'delete'
  mode?: number
}

interface TransactionJournal {
  version: 1 | 2
  id: string
  manifest: JournalResource
  content?: JournalContentResource
  contents?: JournalContentResource[]
}

const resourcesOf = (journal: TransactionJournal): JournalContentResource[] =>
  journal.contents ?? (journal.content ? [journal.content] : [])

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error

const pathExists = async (target: string): Promise<boolean> => {
  try {
    await fs.lstat(target)
    return true
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false
    throw error
  }
}

const stagedPathFor = (relativePath: string, id: string): string => {
  const directory = path.posix.dirname(relativePath)
  const basename = path.posix.basename(relativePath)
  return path.posix.join(directory, `.${basename}.albaz-${id}.tmp`)
}

const transactionPathFor = (id: string): string =>
  path.posix.join(TRANSACTIONS_PATH, id)

const backupPathFor = (id: string, index?: number): string =>
  path.posix.join(transactionPathFor(id), index === undefined ? 'content.backup' : `${index}.backup`)

const journalPathFor = (id: string): string =>
  path.posix.join(transactionPathFor(id), 'transaction.json')

const writeDurably = async (
  target: string,
  bytes: Uint8Array,
  flag: 'w' | 'wx' = 'wx',
  mode = 0o600,
): Promise<void> => {
  await fs.mkdir(path.dirname(target), { recursive: true })
  const handle = await fs.open(target, flag, mode)
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  }
  finally {
    await handle.close()
  }
}

const replaceAtomically = async (target: string, bytes: Uint8Array): Promise<void> => {
  const staged = path.join(
    path.dirname(target),
    `.${path.basename(target)}.albaz-recovery-${randomUUID()}.tmp`,
  )
  try {
    const mode = (await fs.stat(target)).mode & 0o777
    await writeDurably(staged, bytes, 'wx', mode)
    await fs.rename(staged, target)
  }
  finally {
    await fs.rm(staged, { force: true })
  }
}

const currentRevision = async (target: string): Promise<string | null> => {
  try {
    return revisionOf(await fs.readFile(target))
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return null
    throw error
  }
}

const removeRelativeFile = async (dataRoot: string, relativePath: string): Promise<void> => {
  const target = await resolveDataPathForWrite(dataRoot, relativePath)
  await fs.rm(target, { force: true })
}

const cleanupTransaction = async (
  dataRoot: string,
  journal: TransactionJournal,
): Promise<void> => {
  await Promise.all([
    removeRelativeFile(dataRoot, journal.manifest.stagedPath),
    ...resourcesOf(journal).map(content => removeRelativeFile(dataRoot, content.stagedPath)),
  ])
  const transactionPath = await resolveDataPathForWrite(
    dataRoot,
    transactionPathFor(journal.id),
  )
  await fs.rm(transactionPath, { recursive: true, force: true })

  const transactionsPath = await resolveDataPathForWrite(dataRoot, TRANSACTIONS_PATH)
  try {
    await fs.rmdir(transactionsPath)
  }
  catch (error) {
    if (! isNodeError(error) || ! ['ENOENT', 'ENOTEMPTY'].includes(error.code ?? '')) {
      throw error
    }
  }
}

const parseJournal = (
  transactionId: string,
  input: unknown,
): TransactionJournal => {
  const fail = (): never => {
    throw new TransactionRecoveryError(transactionId, 'journal is invalid')
  }
  if (
    typeof input !== 'object'
    || input === null
    || ! [1, 2].includes(Reflect.get(input, 'version'))
    || Reflect.get(input, 'id') !== transactionId
    || ! /^[a-zA-Z0-9-]+$/.test(transactionId)
  ) return fail()

  const manifest = Reflect.get(input, 'manifest')
  if (
    typeof manifest !== 'object'
    || manifest === null
    || Reflect.get(manifest, 'path') !== MANIFEST_PATH
    || Reflect.get(manifest, 'stagedPath') !== stagedPathFor(MANIFEST_PATH, transactionId)
    || typeof Reflect.get(manifest, 'expectedRevision') !== 'string'
    || typeof Reflect.get(manifest, 'nextRevision') !== 'string'
  ) return fail()

  const version = Reflect.get(input, 'version')
  const contents = version === 1
    ? (Reflect.get(input, 'content') === undefined ? [] : [Reflect.get(input, 'content')])
    : Reflect.get(input, 'contents')
  if (! Array.isArray(contents)) return fail()
  const paths = new Set<string>()
  for (const [index, content] of contents.entries()) {
    if (
      typeof content !== 'object'
      || content === null
      || typeof Reflect.get(content, 'path') !== 'string'
      || Reflect.get(content, 'stagedPath') !== stagedPathFor(
        String(Reflect.get(content, 'path')),
        transactionId,
      )
      || ! ManifestRelativePath.safeParse(Reflect.get(content, 'path')).success
      || ! ['create', 'update', ...(version === 2 ? ['delete'] : [])].includes(String(Reflect.get(content, 'operation')))
    ) return fail()

    const operation = Reflect.get(content, 'operation')
    const resourcePath = String(Reflect.get(content, 'path'))
    if (resourcePath === '@albaz' || resourcePath.startsWith('@albaz/') || paths.has(resourcePath)) return fail()
    paths.add(resourcePath)
    if (operation === 'delete' ? Reflect.get(content, 'nextRevision') !== null : typeof Reflect.get(content, 'nextRevision') !== 'string') return fail()
    const expectedRevision = Reflect.get(content, 'expectedRevision')
    const backupPath = Reflect.get(content, 'backupPath')
    if (
      operation === 'create'
        ? expectedRevision !== null || backupPath !== undefined
        : typeof expectedRevision !== 'string' || backupPath !== backupPathFor(transactionId, version === 1 ? undefined : index)
    ) return fail()
  }

  return { version, id: transactionId, manifest, contents } as TransactionJournal
}

const readJournal = async (
  dataRoot: string,
  transactionId: string,
): Promise<TransactionJournal | undefined> => {
  const relativePath = journalPathFor(transactionId)
  try {
    const journalPath = await resolveExistingDataPath(dataRoot, relativePath)
    const input = JSON.parse(await fs.readFile(journalPath, 'utf8')) as unknown
    return parseJournal(transactionId, input)
  }
  catch (cause) {
    if (isNodeError(cause) && cause.code === 'ENOENT') return undefined
    if (cause instanceof TransactionRecoveryError) throw cause
    throw new TransactionRecoveryError(transactionId, 'journal cannot be read', { cause })
  }
}

const assertCommittedContent = async (
  dataRoot: string,
  journal: TransactionJournal,
): Promise<void> => {
  for (const content of resourcesOf(journal)) {
    const target = await resolveDataPathForWrite(dataRoot, content.path)
    const actualRevision = await currentRevision(target)
    if (actualRevision !== content.nextRevision) {
      throw new TransactionRecoveryError(
        journal.id,
        `committed content ${content.path} has revision ${String(actualRevision)}`,
      )
    }
  }
}

const rollbackContent = async (
  dataRoot: string,
  journal: TransactionJournal,
  content: JournalContentResource,
): Promise<void> => {
  const target = await resolveDataPathForWrite(dataRoot, content.path)
  const actualRevision = await currentRevision(target)

  if (content.operation === 'create') {
    if (actualRevision === null) return
    if (actualRevision !== content.nextRevision) {
      throw new TransactionRecoveryError(
        journal.id,
        `new content has unexpected revision ${actualRevision}`,
      )
    }
    await fs.rm(target, { force: true })
    return
  }

  if (actualRevision === content.expectedRevision) return
  if (actualRevision !== content.nextRevision || ! content.backupPath) {
    throw new TransactionRecoveryError(
      journal.id,
      `updated content has unexpected revision ${String(actualRevision)}`,
    )
  }

  const backupPath = await resolveExistingDataPath(dataRoot, content.backupPath)
  const backup = await fs.readFile(backupPath)
  if (revisionOf(backup) !== content.expectedRevision) {
    throw new TransactionRecoveryError(journal.id, 'content backup has an invalid revision')
  }
  if (content.operation === 'delete') {
    const staged = await resolveDataPathForWrite(dataRoot, content.stagedPath)
    await fs.rm(staged, { force: true })
    await writeDurably(staged, backup, 'wx', content.mode)
    await fs.link(staged, target)
  }
  else await replaceAtomically(target, backup)
}

const recoverTransaction = async (
  dataRoot: string,
  journal: TransactionJournal,
): Promise<void> => {
  const manifestTarget = await resolveDataPathForWrite(dataRoot, MANIFEST_PATH)
  const manifestRevision = await currentRevision(manifestTarget)

  if (manifestRevision === journal.manifest.nextRevision) {
    await assertCommittedContent(dataRoot, journal)
  }
  else if (manifestRevision === journal.manifest.expectedRevision) {
    for (const content of resourcesOf(journal).slice().reverse()) {
      await rollbackContent(dataRoot, journal, content)
    }
  }
  else {
    throw new TransactionRecoveryError(
      journal.id,
      `manifest has unexpected revision ${String(manifestRevision)}`,
    )
  }
  await cleanupTransaction(dataRoot, journal)
}

export const hasPendingTransactions = async (dataRoot: string): Promise<boolean> => {
  const transactionsPath = await resolveDataPathForWrite(dataRoot, TRANSACTIONS_PATH)
  try {
    return (await fs.readdir(transactionsPath)).length > 0
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false
    throw error
  }
}

export const recoverTransactions = async (dataRoot: string): Promise<void> => {
  const transactionsPath = await resolveDataPathForWrite(dataRoot, TRANSACTIONS_PATH)
  let entries: Dirent[]
  try {
    entries = await fs.readdir(transactionsPath, { withFileTypes: true })
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return
    throw error
  }

  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (! entry.isDirectory()) {
      throw new TransactionRecoveryError(entry.name, 'transaction entry is not a directory')
    }
    const journal = await readJournal(dataRoot, entry.name)
    if (journal) await recoverTransaction(dataRoot, journal)
    else {
      const transactionPath = await resolveDataPathForWrite(
        dataRoot,
        transactionPathFor(entry.name),
      )
      await fs.rm(transactionPath, { recursive: true, force: true })
    }
  }

  try {
    await fs.rmdir(transactionsPath)
  }
  catch (error) {
    if (! isNodeError(error) || ! ['ENOENT', 'ENOTEMPTY'].includes(error.code ?? '')) {
      throw error
    }
  }
}

const writeJournal = async (
  dataRoot: string,
  journal: TransactionJournal,
  previousContents: (Uint8Array | undefined)[],
): Promise<void> => {
  const transactionPath = await resolveDataPathForWrite(
    dataRoot,
    transactionPathFor(journal.id),
  )
  await fs.mkdir(transactionPath, { recursive: true })
  for (const [index, content] of resourcesOf(journal).entries()) {
    const previousContent = previousContents[index]
    if (content.backupPath && previousContent) {
      const backupPath = await resolveDataPathForWrite(dataRoot, content.backupPath)
      await writeDurably(backupPath, previousContent)
    }
  }

  const journalPath = await resolveDataPathForWrite(dataRoot, journalPathFor(journal.id))
  const stagedJournalPath = `${journalPath}.tmp`
  try {
    await writeDurably(
      stagedJournalPath,
      Buffer.from(`${JSON.stringify(journal, null, 2)}\n`),
    )
    await fs.rename(stagedJournalPath, journalPath)
  }
  finally {
    await fs.rm(stagedJournalPath, { force: true })
  }
}

export const persistMutation = async (
  dataRoot: string,
  mutation: RepositoryMutation,
  manifestBytes: Uint8Array,
): Promise<MutationResult> => {
  const manifestTarget = await resolveExistingDataPath(dataRoot, MANIFEST_PATH)
  const manifestMode = (await fs.stat(manifestTarget)).mode & 0o777
  const actualManifestRevision = revisionOf(await fs.readFile(manifestTarget))
  if (actualManifestRevision !== mutation.expectedManifestRevision) {
    throw new RevisionConflictError(
      'manifest',
      MANIFEST_PATH,
      mutation.expectedManifestRevision,
      actualManifestRevision,
    )
  }

  for (const check of mutation.contentChecks ?? []) {
    const target = await resolveDataPathForWrite(dataRoot, check.path)
    const actualRevision = await currentRevision(target)
    if (actualRevision !== check.expectedRevision) {
      throw new RevisionConflictError(
        'content',
        check.path,
        check.expectedRevision,
        actualRevision,
      )
    }
  }

  const id = randomUUID()
  const writes = [...(mutation.content ? [mutation.content] : []), ...mutation.contentWrites ?? []]
  const targets = new Set<string>()
  const prepared = []
  for (const [index, write] of writes.entries()) {
    if (! ManifestRelativePath.safeParse(write.path).success || write.path === '@albaz' || write.path.startsWith('@albaz/')) {
      throw new InvalidCommandError(`Invalid content write path: ${write.path}`)
    }
    const contentTarget = await resolveDataPathForWrite(dataRoot, write.path)
    if (targets.has(contentTarget) || contentTarget === manifestTarget) throw new InvalidCommandError(`Duplicate content write: ${write.path}`)
    targets.add(contentTarget)
    // Moving/deleting a symlink would otherwise delete its resolved target.
    if (mutation.contentWrites && contentTarget !== path.resolve(dataRoot, write.path)) throw new InvalidCommandError(`Cannot move or rewrite symlinked content: ${write.path}`)
    const contentBytes = write.text === null ? null : Buffer.from(write.text)
    let previousContent: Uint8Array | undefined
    let contentMode = 0o666
    let contentCreated = false
    const exists = await pathExists(contentTarget)
    if (write.expectedRevision === null) {
      if (exists) throw new ContentAlreadyExistsError(write.path)
      contentCreated = true
    }
    else {
      if (! exists) {
        throw new RevisionConflictError(
          'content',
          write.path,
          write.expectedRevision,
          null,
        )
      }
      previousContent = await fs.readFile(contentTarget)
      contentMode = (await fs.stat(contentTarget)).mode & 0o777
      const actualContentRevision = revisionOf(previousContent)
      if (actualContentRevision !== write.expectedRevision) {
        throw new RevisionConflictError(
          'content',
          write.path,
          write.expectedRevision,
          actualContentRevision,
        )
      }
    }
    const resource: JournalContentResource = {
      path: write.path,
      stagedPath: stagedPathFor(write.path, id),
      backupPath: contentCreated ? undefined : backupPathFor(id, index),
      expectedRevision: write.expectedRevision,
      nextRevision: contentBytes === null ? null : revisionOf(contentBytes),
      operation: contentBytes === null ? 'delete' : contentCreated ? 'create' : 'update',
      mode: contentMode,
    }
    prepared.push({ resource, contentTarget, contentBytes, previousContent, contentMode })
  }

  const journal: TransactionJournal = {
    version: 2,
    id,
    manifest: {
      path: MANIFEST_PATH,
      stagedPath: stagedPathFor(MANIFEST_PATH, id),
      expectedRevision: actualManifestRevision,
      nextRevision: revisionOf(manifestBytes),
    },
    contents: prepared.map(entry => entry.resource),
  }

  let journalWritten = false
  try {
    await writeJournal(dataRoot, journal, prepared.map(entry => entry.previousContent))
    journalWritten = true

    const stagedManifest = await resolveDataPathForWrite(dataRoot, journal.manifest.stagedPath)
    await writeDurably(stagedManifest, manifestBytes, 'wx', manifestMode)
    for (const { resource, contentBytes, contentMode } of prepared) {
      if (contentBytes === null) continue
      const stagedContent = await resolveDataPathForWrite(dataRoot, resource.stagedPath)
      await writeDurably(stagedContent, contentBytes, 'wx', contentMode)
    }
    for (const { resource, contentTarget } of prepared) {
      if (resource.operation === 'delete') {
        await fs.unlink(contentTarget)
        continue
      }
      const stagedContent = await resolveDataPathForWrite(dataRoot, resource.stagedPath)
      if (resource.operation === 'create') {
        await fs.link(stagedContent, contentTarget)
        await fs.rm(stagedContent)
      }
      else {
        await fs.rename(stagedContent, contentTarget)
      }
    }
    await fs.rename(stagedManifest, manifestTarget)
  }
  catch (cause) {
    if (journalWritten) {
      try {
        await recoverTransaction(dataRoot, journal)
      }
      catch (recoveryCause) {
        throw new MutationFailedError(
          'Mutation failed and its transaction could not be recovered',
          { cause: new AggregateError([cause, recoveryCause]) },
        )
      }
    }
    else {
      const transactionPath = await resolveDataPathForWrite(
        dataRoot,
        transactionPathFor(id),
      )
      await fs.rm(transactionPath, { recursive: true, force: true })
    }
    throw new MutationFailedError('Mutation could not be persisted', { cause })
  }

  try {
    await cleanupTransaction(dataRoot, journal)
  }
  catch {
    // The manifest is the commit marker. A later open will retry cleanup.
  }

  const changes: FileChange[] = [{ path: MANIFEST_PATH, kind: 'modified' }]
  for (const { resource } of prepared) {
    changes.push({
      path: resource.path,
      kind: resource.operation === 'create' ? 'created' : resource.operation === 'delete' ? 'deleted' : 'modified',
    })
  }
  return {
    manifestRevision: journal.manifest.nextRevision,
    contentRevision: mutation.content ? prepared[0]?.resource.nextRevision ?? undefined : undefined,
    changes,
  }
}
