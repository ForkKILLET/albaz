import type { IncomingMessage } from 'node:http'
import type { ZodType } from 'zod'
import { HttpError } from './errors'

const MAX_BODY_BYTES = 4 * 1024 * 1024

export const readJson = async <T>(request: IncomingMessage, schema: ZodType<T>): Promise<T> => {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'json_required', 'Expected application/json')
  }
  const chunks: Buffer[] = []
  let size = 0
  // Do not destroy the request socket when rejecting an oversized body.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > MAX_BODY_BYTES) {
      request.resume()
      throw new HttpError(413, 'body_too_large', 'Request body exceeds 4 MiB')
    }
    chunks.push(bytes)
  }
  let input: unknown
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new HttpError(400, 'invalid_json', 'Invalid JSON body') }
  const parsed = schema.safeParse(input)
  if (! parsed.success) {
    throw new HttpError(400, 'invalid_request', 'Request validation failed', {
      issues: parsed.error.issues.map(issue => ({ path: issue.path.map(String).join('.'), message: issue.message })),
    })
  }
  return parsed.data
}

export const decodeId = (value: string) => {
  try { return decodeURIComponent(value) }
  catch { throw new HttpError(400, 'invalid_request', 'Invalid post ID encoding') }
}

export const readLimit = (url: URL): number => {
  const input = url.searchParams.get('limit')
  const limit = input === null ? 30 : Number(input)
  if (! Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, 'invalid_request', 'Limit must be an integer from 1 to 1000')
  return limit
}
