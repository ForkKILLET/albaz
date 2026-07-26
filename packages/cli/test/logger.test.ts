import { afterEach, describe, expect, it, vi } from 'vitest'

import { createLogger } from '../src/utils/logger'

describe('CLI logger', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes diagnostics to stderr so command stdout stays machine-readable', () => {
    const writeError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const writeInfo = vi.spyOn(console, 'info').mockImplementation(() => {})
    const logger = createLogger({ topic: 'test' })

    logger.info('loaded config')

    expect(writeError).toHaveBeenCalledOnce()
    expect(writeError.mock.calls[0]?.[0]).toContain('loaded config')
    expect(writeInfo).not.toHaveBeenCalled()
  })
})
