import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const newSessionToken = () => randomBytes(32).toString('base64url')
export const sessionTokenPattern = /^[A-Za-z0-9_-]{43}$/
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const lifetime = 30 * 24 * 60 * 60 * 1000

export const rememberedSessions = (directory: string, project: string, origin: string) => {
  const scope = hash(JSON.stringify([project, origin]))
  const file = (token: string) => path.join(directory, `${scope}-${hash(token)}`)
  const revoke = async (token: string) => { await fs.rm(file(token), { force: true }) }
  const create = async () => {
    const token = newSessionToken()
    const expiresAt = Date.now() + lifetime
    await fs.mkdir(directory, { recursive: true, mode: 0o700 })
    await fs.writeFile(file(token), String(expiresAt), { flag: 'wx', mode: 0o600 })
    return { token, expiresAt }
  }
  const accepts = async (token: string) => {
    let expiresAt: number
    try { expiresAt = Number(await fs.readFile(file(token), 'utf8')) }
    catch (cause) {
      if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'ENOENT') return false
      throw cause
    }
    if (Number.isSafeInteger(expiresAt) && expiresAt > Date.now()) return true
    await revoke(token)
    return false
  }
  return { scope, create, accepts, revoke }
}
