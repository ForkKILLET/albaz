import { EventEmitter } from 'node:events'
import http from 'node:http'

import connect from 'connect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ViteDevServer } from 'vite'

import type { ProjectConfigLoader } from '../src/config/loader'
import { serve } from '../src/utils/serve'
import type { ServeResult } from '../src/utils/serve'
import { waitForServerShutdown } from '../src/utils/shutdown'
import type { SignalSource } from '../src/utils/shutdown'

const createServiceStub = (close = vi.fn(async () => {})) => ({
  app: connect(),
  server: http.createServer(),
  close,
}) satisfies ServeResult

describe('server shutdown', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('closes on SIGTERM without exiting and removes both signal listeners', async () => {
    const signals = new EventEmitter()
    const close = vi.fn(async () => {})
    const service = createServiceStub(close)
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
    vi.spyOn(console, 'log').mockImplementation(() => {})

    const pending = waitForServerShutdown(service, signals as SignalSource)
    expect(signals.listenerCount('SIGINT')).toBe(1)
    expect(signals.listenerCount('SIGTERM')).toBe(1)

    signals.emit('SIGTERM')
    await pending

    expect(close).toHaveBeenCalledOnce()
    expect(exit).not.toHaveBeenCalled()
    expect(signals.listenerCount('SIGINT')).toBe(0)
    expect(signals.listenerCount('SIGTERM')).toBe(0)
  })

  it('removes signal listeners when the server closes independently', async () => {
    const signals = new EventEmitter()
    const service = createServiceStub()

    const pending = waitForServerShutdown(service, signals as SignalSource)
    service.server.emit('close')
    await pending

    expect(service.close).not.toHaveBeenCalled()
    expect(signals.listenerCount('SIGINT')).toBe(0)
    expect(signals.listenerCount('SIGTERM')).toBe(0)
  })

  it('closes the HTTP and Vite servers exactly once', async () => {
    const viteClose = vi.fn(async () => {})
    const viteInfo = vi.fn()
    const viteServer = {
      close: viteClose,
      config: { customLogger: { info: viteInfo } },
      middlewares: connect(),
    } as unknown as ViteDevServer
    const configLoader = {
      load: vi.fn(async () => ({ data: { endpoint: './data' } })),
      source: undefined,
    } satisfies ProjectConfigLoader
    const httpServer = http.createServer()

    const service = await serve('dev', {
      host: '127.0.0.1',
      port: 0,
      dataMode: 'direct',
      configLoader,
      httpServer,
      viteServer,
    })

    await Promise.all([service.close(), service.close()])

    expect(service.server.listening).toBe(false)
    expect(viteClose).toHaveBeenCalledOnce()
    expect(viteInfo).toHaveBeenCalledWith('vite server closed')
  })
})
