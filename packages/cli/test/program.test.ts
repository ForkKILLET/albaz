import { describe, expect, it } from 'vitest'

import { createCli } from '../src/program'

const getCommand = (name: string) => {
  const command = createCli().commands.find(command => command.name() === name)
  if (! command) throw new Error(`Missing command: ${name}`)
  return command
}

describe('CLI defaults', () => {
  it('defines project-wide options once on the root command', () => {
    const cli = createCli()

    expect(cli.options.some(option => option.long === '--data-dir')).toBe(true)
    expect(cli.options.some(option => option.long === '--config')).toBe(true)
    expect(getCommand('dev').options.some(option => option.long === '--data-dir')).toBe(false)
    expect(getCommand('dev').options.some(option => option.long === '--config')).toBe(false)
    expect(getCommand('preview').options.some(option => option.long === '--data-dir')).toBe(false)
    expect(getCommand('preview').options.some(option => option.long === '--config')).toBe(false)
  })

  it('accepts global project options after an existing subcommand', async () => {
    const cli = createCli()
    const dev = cli.commands.find(command => command.name() === 'dev')
    if (! dev) throw new Error('Missing dev command')
    let dataDir: unknown
    let config: unknown
    dev.action((_options, command) => {
      dataDir = command.optsWithGlobals().dataDir
      config = command.optsWithGlobals().config
    })

    await cli.parseAsync([
      'node',
      'albaz',
      'dev',
      '--data-dir', './fixture',
      '--config', './custom.yaml',
    ])

    expect(dataDir).toBe('./fixture')
    expect(config).toBe('./custom.yaml')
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
