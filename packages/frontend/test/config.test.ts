import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadRuntimeConfig, RUNTIME_CONFIG_URL } from '../src/stores/config'
import { HttpError } from '../src/utils/errors'

describe('loadRuntimeConfig', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads and validates the versioned runtime config', async () => {
    const config = {
      version: 1,
      dataEndpoint: '/data',
      legacyBlogTitle: 'Test blog',
    }
    const fetchMock = vi.fn().mockResolvedValue(Response.json(config))
    vi.stubGlobal('fetch', fetchMock)

    await expect(loadRuntimeConfig()).resolves.toEqual(config)
    expect(fetchMock).toHaveBeenCalledWith('./@albaz/runtime.json')
  })

  it('rejects unsupported config versions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      version: 2,
      dataEndpoint: '/data',
    })))

    await expect(loadRuntimeConfig()).rejects.toMatchObject({ name: 'ZodError' })
  })

  it('rejects unsuccessful config responses before parsing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('missing', { status: 404, statusText: 'Not Found' }),
    ))

    await expect(loadRuntimeConfig()).rejects.toEqual(
      new HttpError(RUNTIME_CONFIG_URL, 404, 'Not Found'),
    )
  })
})
