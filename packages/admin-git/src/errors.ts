export class GitAdapterError extends Error {
  override name = 'GitAdapterError'
  readonly code: string

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}
