import fs from 'node:fs/promises'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { CommanderError } from 'commander'
import { createCli } from '../src/program'

describe('CLI import boundaries', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not replace stdout methods when the logger is imported in a TTY', async () => {
    vi.resetModules()
    const isTTYDescriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY')
    const cursorTo = process.stdout.cursorTo
    const clearLine = process.stdout.clearLine

    Object.defineProperty(process.stdout, 'isTTY', {
      configurable: true,
      value: true,
    })

    try {
      await import('../src/utils/logger')

      expect(process.stdout.cursorTo).toBe(cursorTo)
      expect(process.stdout.clearLine).toBe(clearLine)
    }
    finally {
      if (isTTYDescriptor) {
        Object.defineProperty(process.stdout, 'isTTY', isTTYDescriptor)
      }
      else {
        delete (process.stdout as Partial<NodeJS.WriteStream>).isTTY
      }
    }
  })

  it('does not expose the executable entry as an importable package subpath', async () => {
    const packageJson = JSON.parse(
      await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { exports: Record<string, unknown>, bin: Record<string, string> }

    expect(packageJson.exports).not.toHaveProperty('./bin')
    expect(packageJson.bin).toEqual({ albaz: './dist/index.js' })
  })

  it('reports parser failures without terminating the host process', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
    const cli = createCli().configureOutput({ writeErr: () => {} })

    await expect(cli.parseAsync(['node', 'albaz', '--invalid-option']))
      .rejects.toBeInstanceOf(CommanderError)
    expect(exit).not.toHaveBeenCalled()
  })

  it('reports fatal command errors without terminating the host process', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
    const writeError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [{ CliError }, { createLogger }] = await Promise.all([
      import('../src/errors'),
      import('../src/utils/logger'),
    ])
    const logger = createLogger({ topic: 'test' })

    expect(() => logger.fatal('broken command')).toThrow(CliError)
    expect(exit).not.toHaveBeenCalled()
    expect(writeError).toHaveBeenCalledOnce()
  })
})
