import fs from 'node:fs/promises'
import path from 'node:path'

import { PathOutsideDataRootError } from '../../errors'

const isWithin = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate)
  return relative === '' || (
    ! path.isAbsolute(relative)
    && relative !== '..'
    && ! relative.startsWith(`..${path.sep}`)
  )
}

export const assertWithinDataRoot = (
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
  assertWithinDataRoot(dataRoot, candidate, relativePath)

  const resolved = await fs.realpath(candidate)
  assertWithinDataRoot(dataRoot, resolved, relativePath)
  return resolved
}

const findExistingAncestor = async (candidate: string): Promise<string> => {
  let current = candidate
  while (true) {
    try {
      await fs.lstat(current)
      return current
    }
    catch (error) {
      if (! (error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
      const parent = path.dirname(current)
      if (parent === current) throw error
      current = parent
    }
  }
}

export const resolveDataPathForWrite = async (
  dataRoot: string,
  relativePath: string,
): Promise<string> => {
  const candidate = path.resolve(dataRoot, ...relativePath.split('/'))
  assertWithinDataRoot(dataRoot, candidate, relativePath)

  const ancestor = await findExistingAncestor(candidate)
  const resolvedAncestor = await fs.realpath(ancestor)
  assertWithinDataRoot(dataRoot, resolvedAncestor, relativePath)

  if (ancestor === candidate) return resolvedAncestor
  const unresolved = path.relative(ancestor, candidate)
  const resolved = path.resolve(resolvedAncestor, unresolved)
  assertWithinDataRoot(dataRoot, resolved, relativePath)
  return resolved
}
