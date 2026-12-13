import { randomUUID } from 'node:crypto'
import os from 'node:os'
import fs from 'node:fs/promises'

import { WriteLockedError } from '../../errors'
import { resolveDataPathForWrite } from './paths'

export const LOCK_PATH = '@albaz/.admin.lock'

interface LockOwner {
  version: 1
  id: string
  hostname: string
  pid: number
}

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error

const parseLockOwner = (input: unknown): LockOwner | undefined => {
  if (
    typeof input !== 'object'
    || input === null
    || Reflect.get(input, 'version') !== 1
    || typeof Reflect.get(input, 'id') !== 'string'
    || typeof Reflect.get(input, 'hostname') !== 'string'
    || typeof Reflect.get(input, 'pid') !== 'number'
  ) return undefined
  return input as LockOwner
}

const readLockOwner = async (lockPath: string): Promise<LockOwner | undefined> => {
  try {
    const text = await fs.readFile(lockPath, 'utf8')
    return parseLockOwner(JSON.parse(text) as unknown)
  }
  catch {
    return undefined
  }
}

const processIsAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  }
  catch (error) {
    return ! (isNodeError(error) && error.code === 'ESRCH')
  }
}

const removeStaleLock = async (lockPath: string): Promise<boolean> => {
  const owner = await readLockOwner(lockPath)
  if (
    ! owner
    || owner.hostname !== os.hostname()
    || processIsAlive(owner.pid)
  ) return false

  try {
    await fs.unlink(lockPath)
    return true
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return true
    return false
  }
}

export const withWriteLock = async <T>(
  dataRoot: string,
  operation: () => Promise<T>,
): Promise<T> => withFileLock(await resolveDataPathForWrite(dataRoot, LOCK_PATH), operation, LOCK_PATH)

export const withFileLock = async <T>(lockPath: string, operation: () => Promise<T>, label = lockPath): Promise<T> => {
  const owner: LockOwner = {
    version: 1,
    id: randomUUID(),
    hostname: os.hostname(),
    pid: process.pid,
  }

  let handle: fs.FileHandle | undefined
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      handle = await fs.open(lockPath, 'wx', 0o600)
      break
    }
    catch (cause) {
      if (! isNodeError(cause) || cause.code !== 'EEXIST') throw cause
      if (attempt > 0 || ! await removeStaleLock(lockPath)) {
        throw new WriteLockedError(label, { cause })
      }
    }
  }

  if (! handle) throw new WriteLockedError(label)
  try {
    await handle.writeFile(`${JSON.stringify(owner)}\n`)
    await handle.sync()
  }
  catch (cause) {
    await handle.close()
    await fs.rm(lockPath, { force: true })
    throw cause
  }
  await handle.close()

  try {
    return await operation()
  }
  finally {
    const currentOwner = await readLockOwner(lockPath)
    if (currentOwner?.id === owner.id) {
      await fs.rm(lockPath, { force: true })
    }
  }
}
