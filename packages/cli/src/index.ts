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
    console.error(error)
    process.exitCode = 1
  }
}
