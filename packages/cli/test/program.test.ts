import { describe, expect, it } from 'vitest'

import { createCli } from '../src/program'

const getCommand = (name: string) => {
  const command = createCli().commands.find(command => command.name() === name)
  if (! command) throw new Error(`Missing command: ${name}`)
  return command
}

describe('CLI defaults', () => {
  it('defines data-dir once as a root option', () => {
    const cli = createCli()

    expect(cli.options.some(option => option.long === '--data-dir')).toBe(true)
    expect(getCommand('dev').options.some(option => option.long === '--data-dir')).toBe(false)
    expect(getCommand('preview').options.some(option => option.long === '--data-dir')).toBe(false)
  })

  it('continues accepting a global data-dir after an existing subcommand', async () => {
    const cli = createCli()
    const dev = cli.commands.find(command => command.name() === 'dev')
    if (! dev) throw new Error('Missing dev command')
    let dataDir: unknown
    dev.action((_options, command) => {
      dataDir = command.optsWithGlobals().dataDir
    })

    await cli.parseAsync(['node', 'albaz', 'dev', '--data-dir', './fixture'])

    expect(dataDir).toBe('./fixture')
  })

  it('keeps dev defaults independent from preview defaults', () => {
    expect(getCommand('dev').opts()).toMatchObject({
      host: 'localhost',
      port: 1800,
      dataMode: 'static',
    })

    expect(getCommand('preview').opts()).toMatchObject({
      host: 'localhost',
      port: 1801,
      dataMode: 'direct',
      distMode: 'auto',
    })
  })
})
