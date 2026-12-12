import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { constants } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const require = createRequire(import.meta.url)
const workspace = fileURLToPath(new URL('../', import.meta.url))
const [, , target, ...args] = process.argv
const admin = target === 'admin'
if (! admin && target !== 'frontend') {
  console.error('Usage: node scripts/dev.mjs <frontend|admin> [albaz options]')
  process.exit(1)
}
const { values: { config } } = parseArgs({
  args, strict: false,
  options: { config: { type: 'string', short: 'c' } },
})
const configPath = path.resolve(typeof config === 'string' ? config : 'albaz.config.{ts,mts,cts,js,mjs,cjs,json,yaml,yml}')
const backend = path.join(workspace, 'packages/{cli,admin-cli,admin-core,admin-git,admin-server,schema}/src/**/*')
const help = args.includes('--help') || args.includes('-h')
const child = spawn(process.execPath, [
  '--conditions=@albaz/source', require.resolve('tsx/cli'),
  ...(help ? [] : ['watch', '--clear-screen=false', '--include', backend, '--include', configPath]),
  path.join(workspace, 'packages/cli/src/index.ts'),
  ...(admin ? ['admin', '--dev'] : ['dev', '--vite-root', path.join(workspace, 'packages/frontend')]),
  ...args,
], {
  // On POSIX the launcher relays Ctrl-C; do not also deliver it to the watcher and server via the terminal.
  detached: process.platform !== 'win32',
  stdio: ['ignore', 'inherit', 'inherit'],
  env: admin ? { ...process.env, ALBAZ_ADMIN_DEV_TOKEN: randomBytes(32).toString('base64url') } : process.env,
})

let stopping = false
const stop = signal => {
  if (stopping) return
  stopping = true
  child.kill(signal)
}
const interrupt = () => stop('SIGINT')
const terminate = () => stop('SIGTERM')
process.on('SIGINT', interrupt)
process.on('SIGTERM', terminate)
child.on('exit', (code, signal) => {
  process.off('SIGINT', interrupt)
  process.off('SIGTERM', terminate)
  process.exitCode = code ?? (128 + constants.signals[signal])
})
