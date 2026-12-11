import type { ServeResult } from './serve'

type ShutdownSignal = 'SIGINT' | 'SIGTERM'

export interface SignalSource {
  once(event: ShutdownSignal, listener: () => void): unknown
  off(event: ShutdownSignal, listener: () => void): unknown
}

export const waitForServerShutdown = (
  service: Pick<ServeResult, 'server' | 'close'>,
  signalSource: SignalSource = process,
): Promise<void> => new Promise((resolve, reject) => {
  let settled = false

  const cleanup = () => {
    signalSource.off('SIGINT', onSigint)
    signalSource.off('SIGTERM', onSigterm)
    service.server.off('close', onServerClose)
  }

  const shutdown = () => {
    if (settled) return
    settled = true
    cleanup()
    console.log()
    void service.close().then(resolve, reject)
  }

  const onSigint = () => shutdown()
  const onSigterm = () => shutdown()
  const onServerClose = () => {
    if (settled) return
    settled = true
    cleanup()
    resolve()
  }

  signalSource.once('SIGINT', onSigint)
  signalSource.once('SIGTERM', onSigterm)
  service.server.once('close', onServerClose)
})
