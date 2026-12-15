import { describe, expect, expectTypeOf, it } from 'vitest'

import { createCli } from '../src/program'

const getCommand = (name: string) => {
  const command = createCli().commands.find(command => command.name() === name)
  if (! command) throw new Error(`Missing command: ${name}`)
  return command
}

describe('CLI defaults', () => {
  it('infers root option types from Commander declarations', () => {
    const options = createCli().opts()

    expectTypeOf(options.config).toEqualTypeOf<string | undefined>()
    expectTypeOf(options.dataDir).toEqualTypeOf<string | undefined>()
    expectTypeOf(options.json).toEqualTypeOf<true | undefined>()
  })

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
    let viteRoot: unknown
    dev.action(function() {
      dataDir = this.optsWithGlobals().dataDir
      config = this.optsWithGlobals().config
      viteRoot = this.opts().viteRoot
    })

    await cli.parseAsync([
      'node',
      'albaz',
      'dev',
      '--data-dir', './fixture',
      '--config', './custom.yaml',
      '--vite-root', './renderer',
    ])

    expect(dataDir).toBe('./fixture')
    expect(config).toBe('./custom.yaml')
    expect(viteRoot).toBe('./renderer')
  })

  it('leaves serving modes unset until project configuration is available', () => {
    expect(getCommand('dev').opts().dataMode).toBeUndefined()
    expect(getCommand('preview').opts().dataMode).toBeUndefined()
  })

  it('keeps dev defaults independent from preview defaults', () => {
    expect(getCommand('dev').opts()).toMatchObject({
      host: 'localhost',
      port: 1800,
    })

    expect(getCommand('preview').opts()).toMatchObject({
      host: 'localhost',
      port: 1801,
      distMode: 'auto',
    })
    expect(getCommand('admin').opts()).toEqual({ port: 1802 })
  })
})
