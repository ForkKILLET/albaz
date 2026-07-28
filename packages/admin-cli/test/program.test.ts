import { describe, expectTypeOf, it } from 'vitest'

import { createAdminCli } from '../src/program'

describe('admin CLI option types', () => {
  it('infers root options from Commander declarations', () => {
    const options = createAdminCli().opts()

    expectTypeOf(options.dataDir).toEqualTypeOf<string | undefined>()
    expectTypeOf(options.json).toEqualTypeOf<true | undefined>()
  })
})
