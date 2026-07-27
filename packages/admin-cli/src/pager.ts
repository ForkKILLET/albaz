import { spawn } from 'node:child_process'

export type PagerRunner = (
  pager: string,
  text: string,
) => Promise<void>

const defaultPager = (): string =>
  process.platform === 'win32' ? 'more' : 'less -FRX'

export const resolvePager = (
  explicit: string | boolean | undefined,
  configured: string | false | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | false => {
  if (explicit === false) return false
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim()
  if (env.ALBAZ_PAGER?.trim()) return env.ALBAZ_PAGER.trim()
  if (configured === false) return false
  if (configured?.trim()) return configured.trim()
  if (env.PAGER?.trim()) return env.PAGER.trim()
  return defaultPager()
}

export const runPager: PagerRunner = async (pager, text) => {
  const child = process.platform === 'win32'
    ? spawn(pager, {
        shell: true,
        stdio: ['pipe', 'inherit', 'inherit'],
      })
    : spawn(process.env.SHELL || '/bin/sh', [
        '-c',
        pager,
      ], {
        stdio: ['pipe', 'inherit', 'inherit'],
      })

  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.stdin.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(new Error(
        signal
          ? `Pager terminated by signal ${signal}`
          : `Pager exited with code ${String(code)}`,
      ))
    })
    child.stdin.end(text)
  })
}
