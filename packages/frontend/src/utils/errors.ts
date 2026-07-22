import type { ZodError } from 'zod'

export class PostNotFoundError extends Error {
  name = 'PostNotFoundError'

  constructor(routePath: string) {
    super(`Post not found: ${routePath}`)
  }
}

export class HttpError extends Error {
  name = 'HttpError'
  readonly url: string
  readonly status: number
  readonly statusText: string

  constructor(
    url: string,
    status: number,
    statusText: string,
  ) {
    super(`Request failed: ${status} ${statusText} (${url})`)
    this.url = url
    this.status = status
    this.statusText = statusText
  }
}

export type AllError =
  | PostNotFoundError
  | HttpError
  | ZodError
  | Error
