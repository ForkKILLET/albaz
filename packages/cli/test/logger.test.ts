import { stripVTControlCharacters } from 'node:util'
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

  it('keeps debug diagnostics silent by default', () => {
    const writeError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logger = createLogger({ topic: 'test' })

    logger.debug('loaded config')

    expect(writeError).not.toHaveBeenCalled()
  })

  it('writes debug diagnostics to stderr when enabled', () => {
    const writeError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logger = createLogger({ topic: 'test', debug: true })

    logger.debug('loaded config')

    expect(writeError).toHaveBeenCalledOnce()
    expect(stripVTControlCharacters(writeError.mock.calls[0]![0])).toContain('test [D] loaded config')
  })
})
