import fs from 'node:fs/promises'
import path from 'node:path'

import { PathOutsideDataRootError } from '../errors'

const isWithin = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate)
  return relative === '' || (
    ! path.isAbsolute(relative)
    && relative !== '..'
    && ! relative.startsWith(`..${path.sep}`)
  )
}

const assertWithin = (
  root: string,
  candidate: string,
  relativePath: string,
): void => {
  if (! isWithin(root, candidate)) {
    throw new PathOutsideDataRootError(relativePath, candidate)
  }
}

export const resolveExistingDataPath = async (
  dataRoot: string,
  relativePath: string,
): Promise<string> => {
  const candidate = path.resolve(dataRoot, ...relativePath.split('/'))
  assertWithin(dataRoot, candidate, relativePath)

  const resolved = await fs.realpath(candidate)
  assertWithin(dataRoot, resolved, relativePath)
  return resolved
}
