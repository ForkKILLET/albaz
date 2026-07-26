#!/usr/bin/env node

import { CommanderError } from 'commander'

import { CliError } from './errors'
import { createCli } from './program'

const cli = createCli()

try {
  await cli.parseAsync()
}
catch (error) {
  if (error instanceof CliError || error instanceof CommanderError) {
    process.exitCode = error.exitCode
  }
  else {
    const {
      errorDocument,
      exitCodeFor,
      formatAdminError,
      isAdminError,
    } = await import('@albaz/admin-cli/errors')
    if (isAdminError(error)) {
      const { json } = cli.opts<{ json?: boolean }>()
      console.error(json
        ? JSON.stringify(errorDocument(error), null, 2)
        : formatAdminError(error))
      process.exitCode = exitCodeFor(error)
    }
    else {
      console.error(error)
      process.exitCode = 1
    }
  }
}
