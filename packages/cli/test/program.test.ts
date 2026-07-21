import { describe, expect, it } from 'vitest'

import { createCli } from '../src/program'

const getCommand = (name: string) => {
  const command = createCli().commands.find(command => command.name() === name)
  if (! command) throw new Error(`Missing command: ${name}`)
  return command
}

describe('CLI defaults', () => {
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
