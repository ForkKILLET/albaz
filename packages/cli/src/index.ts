#!/usr/bin/env node

import { CommanderError } from 'commander'

import { CliError } from './errors'
import { createCli } from './program'

try {
  await createCli().parseAsync()
}
catch (error) {
  if (error instanceof CliError || error instanceof CommanderError) {
    process.exitCode = error.exitCode
  }
  else {
    const { errorDocument, exitCodeFor, isAdminError } = await import('@albaz/admin-cli/errors')
    if (isAdminError(error)) {
      console.error(JSON.stringify(errorDocument(error), null, 2))
      process.exitCode = exitCodeFor(error)
    }
    else {
      console.error(error)
      process.exitCode = 1
    }
  }
}
