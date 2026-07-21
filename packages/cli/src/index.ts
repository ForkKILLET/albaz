#!/usr/bin/env node

import { createCli } from './program'

await createCli().parseAsync()
