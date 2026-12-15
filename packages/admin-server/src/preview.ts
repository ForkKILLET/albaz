import fs from 'node:fs/promises'
import path from 'node:path'

import { PathOutsideDataRootError, resolveExistingDataPath } from '@albaz/admin-core'
import { ManifestRelativePath } from '@albaz/schema'
import { HttpError } from './errors'

const imageTypes = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.avif', 'image/avif'],
])
const faviconTypes = new Map([...imageTypes, ['.svg', 'image/svg+xml'], ['.ico', 'image/x-icon']])
const isPrivate = (segments: string[]) => segments.some(segment => segment.startsWith('.') || segment === '@albaz')
const maxBytes = 20 * 1024 * 1024

const readPreviewFile = async (dataRoot: string, requestedPath: string | null, kind: 'image' | 'file', types = imageTypes) => {
  const imageType = (file: string) => types.get(path.extname(file).toLowerCase())
  const notFound = () => new HttpError(404, `preview_${kind}_not_found`, `Local preview ${kind} is unavailable`)
  const parsed = ManifestRelativePath.safeParse(requestedPath)
  if (! parsed.success || isPrivate(parsed.data.split('/'))) throw notFound()
  const type = kind === 'image' ? imageType(parsed.data) : 'application/octet-stream'
  if (! type) throw notFound()
  try {
    const resolved = await resolveExistingDataPath(dataRoot, parsed.data)
    if ((kind === 'image' && imageType(resolved) !== type) || isPrivate(path.relative(dataRoot, resolved).split(path.sep))) throw notFound()
    const stat = await fs.stat(resolved)
    if (! stat.isFile()) throw notFound()
    if (stat.size > maxBytes) throw new HttpError(413, `preview_${kind}_too_large`, `Local preview ${kind} exceeds 20 MiB`)
    return { type, bytes: await fs.readFile(resolved) }
  }
  catch (cause) {
    if (cause instanceof PathOutsideDataRootError || (cause instanceof Error && 'code' in cause
      && ['ENOENT', 'ENOTDIR', 'EACCES'].includes(String(cause.code)))) throw notFound()
    throw cause
  }
}

export const readPreviewImage = (root: string, file: string | null, favicon: boolean) =>
  readPreviewFile(root, file, 'image', favicon ? faviconTypes : imageTypes)
export const readTypstResource = (root: string, file: string | null) => readPreviewFile(root, file, 'file')
