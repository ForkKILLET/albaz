import { describe, expect, expectTypeOf, it } from 'vitest'

import { createAdminCli } from '../src/program'

describe('admin CLI option types', () => {
  it('infers root options from Commander declarations', () => {
    const options = createAdminCli().opts()

    expectTypeOf(options.dataDir).toEqualTypeOf<string | undefined>()
    expectTypeOf(options.json).toEqualTypeOf<true | undefined>()
  })

  it('shows inherited field selection in post get help', () => {
    const post = createAdminCli().commands.find(command =>
      command.name() === 'post')
    const get = post?.commands.find(command => command.name() === 'get')

    expect(get?.helpInformation()).toContain(
      '-f, --fields <fields>',
    )
  })
})
