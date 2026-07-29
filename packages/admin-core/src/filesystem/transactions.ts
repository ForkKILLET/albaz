import { randomUUID } from 'node:crypto'
import type { Dirent } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

import { MANIFEST_PATH } from '@albaz/schema'

import {
  ContentAlreadyExistsError,
  MutationFailedError,
  RevisionConflictError,
  TransactionRecoveryError,
} from '../errors'
import type { FileChange, MutationResult, RepositoryMutation } from '../models'
import { revisionOf } from '../revision'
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
  nextRevision: string
  operation: 'create' | 'update'
}

interface TransactionJournal {
  version: 1
  id: string
  manifest: JournalResource
  content?: JournalContentResource
}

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

const backupPathFor = (id: string): string =>
  path.posix.join(transactionPathFor(id), 'content.backup')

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
    journal.content && removeRelativeFile(dataRoot, journal.content.stagedPath),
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
    || Reflect.get(input, 'version') !== 1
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

  const content = Reflect.get(input, 'content')
  if (content !== undefined) {
    if (
      typeof content !== 'object'
      || content === null
      || typeof Reflect.get(content, 'path') !== 'string'
      || Reflect.get(content, 'stagedPath') !== stagedPathFor(
        String(Reflect.get(content, 'path')),
        transactionId,
      )
      || typeof Reflect.get(content, 'nextRevision') !== 'string'
      || ! ['create', 'update'].includes(String(Reflect.get(content, 'operation')))
    ) return fail()

    const operation = Reflect.get(content, 'operation')
    const expectedRevision = Reflect.get(content, 'expectedRevision')
    const backupPath = Reflect.get(content, 'backupPath')
    if (
      operation === 'create'
        ? expectedRevision !== null || backupPath !== undefined
        : typeof expectedRevision !== 'string' || backupPath !== backupPathFor(transactionId)
    ) return fail()
  }

  return input as TransactionJournal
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
  if (! journal.content) return
  const target = await resolveDataPathForWrite(dataRoot, journal.content.path)
  const actualRevision = await currentRevision(target)
  if (actualRevision !== journal.content.nextRevision) {
    throw new TransactionRecoveryError(
      journal.id,
      `committed content has revision ${String(actualRevision)}`,
    )
  }
}

const rollbackContent = async (
  dataRoot: string,
  journal: TransactionJournal,
): Promise<void> => {
  if (! journal.content) return
  const target = await resolveDataPathForWrite(dataRoot, journal.content.path)
  const actualRevision = await currentRevision(target)

  if (journal.content.operation === 'create') {
    if (actualRevision === null) return
    if (actualRevision !== journal.content.nextRevision) {
      throw new TransactionRecoveryError(
        journal.id,
        `new content has unexpected revision ${actualRevision}`,
      )
    }
    await fs.rm(target, { force: true })
    return
  }

  if (actualRevision === journal.content.expectedRevision) return
  if (actualRevision !== journal.content.nextRevision || ! journal.content.backupPath) {
    throw new TransactionRecoveryError(
      journal.id,
      `updated content has unexpected revision ${String(actualRevision)}`,
    )
  }

  const backupPath = await resolveExistingDataPath(dataRoot, journal.content.backupPath)
  const backup = await fs.readFile(backupPath)
  if (revisionOf(backup) !== journal.content.expectedRevision) {
    throw new TransactionRecoveryError(journal.id, 'content backup has an invalid revision')
  }
  await replaceAtomically(target, backup)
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
    await rollbackContent(dataRoot, journal)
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
  previousContent: Uint8Array | undefined,
): Promise<void> => {
  const transactionPath = await resolveDataPathForWrite(
    dataRoot,
    transactionPathFor(journal.id),
  )
  await fs.mkdir(transactionPath, { recursive: true })
  if (journal.content?.backupPath && previousContent) {
    const backupPath = await resolveDataPathForWrite(dataRoot, journal.content.backupPath)
    await writeDurably(backupPath, previousContent)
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

  let contentTarget: string | undefined
  let contentBytes: Uint8Array | undefined
  let previousContent: Uint8Array | undefined
  let contentCreated = false
  let contentMode = 0o666
  if (mutation.content) {
    contentTarget = await resolveDataPathForWrite(dataRoot, mutation.content.path)
    contentBytes = Buffer.from(mutation.content.text)
    const exists = await pathExists(contentTarget)
    if (mutation.content.expectedRevision === null) {
      if (exists) throw new ContentAlreadyExistsError(mutation.content.path)
      contentCreated = true
    }
    else {
      if (! exists) {
        throw new RevisionConflictError(
          'content',
          mutation.content.path,
          mutation.content.expectedRevision,
          null,
        )
      }
      previousContent = await fs.readFile(contentTarget)
      contentMode = (await fs.stat(contentTarget)).mode & 0o777
      const actualContentRevision = revisionOf(previousContent)
      if (actualContentRevision !== mutation.content.expectedRevision) {
        throw new RevisionConflictError(
          'content',
          mutation.content.path,
          mutation.content.expectedRevision,
          actualContentRevision,
        )
      }
    }
  }

  const id = randomUUID()
  const journal: TransactionJournal = {
    version: 1,
    id,
    manifest: {
      path: MANIFEST_PATH,
      stagedPath: stagedPathFor(MANIFEST_PATH, id),
      expectedRevision: actualManifestRevision,
      nextRevision: revisionOf(manifestBytes),
    },
    content: mutation.content && contentBytes
      ? {
          path: mutation.content.path,
          stagedPath: stagedPathFor(mutation.content.path, id),
          backupPath: contentCreated ? undefined : backupPathFor(id),
          expectedRevision: mutation.content.expectedRevision,
          nextRevision: revisionOf(contentBytes),
          operation: contentCreated ? 'create' : 'update',
        }
      : undefined,
  }

  let journalWritten = false
  try {
    await writeJournal(dataRoot, journal, previousContent)
    journalWritten = true

    const stagedManifest = await resolveDataPathForWrite(dataRoot, journal.manifest.stagedPath)
    await writeDurably(stagedManifest, manifestBytes, 'wx', manifestMode)
    if (journal.content && contentBytes && contentTarget) {
      const stagedContent = await resolveDataPathForWrite(dataRoot, journal.content.stagedPath)
      await writeDurably(stagedContent, contentBytes, 'wx', contentMode)
      if (contentCreated) {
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
  if (mutation.content && contentBytes) {
    changes.push({
      path: mutation.content.path,
      kind: contentCreated ? 'created' : 'modified',
    })
  }
  return {
    manifestRevision: journal.manifest.nextRevision,
    contentRevision: journal.content?.nextRevision,
    changes,
  }
}
