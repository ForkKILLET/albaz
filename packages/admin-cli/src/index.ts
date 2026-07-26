#!/usr/bin/env node

import { CommanderError } from 'commander'

import { nodeIo } from './context'
import { errorDocument, exitCodeFor, formatAdminError } from './errors'
import { createAdminCli } from './program'

const cli = createAdminCli()

try {
  await cli.parseAsync()
}
catch (error) {
  if (! (error instanceof CommanderError)) {
    const { json } = cli.opts<{ json?: boolean }>()
    nodeIo.writeError(json
      ? `${JSON.stringify(errorDocument(error), null, 2)}\n`
      : `${formatAdminError(error, { color: nodeIo.color })}\n`)
  }
  process.exitCode = exitCodeFor(error)
}
