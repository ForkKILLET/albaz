#!/usr/bin/env node

import { CommanderError } from 'commander'

import { nodeIo } from './context'
import { errorDocument, exitCodeFor } from './errors'
import { createAdminCli } from './program'

try {
  await createAdminCli().parseAsync()
}
catch (error) {
  if (! (error instanceof CommanderError)) {
    nodeIo.writeError(`${JSON.stringify(errorDocument(error), null, 2)}\n`)
  }
  process.exitCode = exitCodeFor(error)
}
