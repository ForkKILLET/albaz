import { createHash } from 'node:crypto'

import type { Revision } from './models'

export const revisionOf = (
  content: string | Uint8Array,
): Revision => `sha256:${createHash('sha256').update(content).digest('hex')}`
