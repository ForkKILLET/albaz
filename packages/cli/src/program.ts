import { Argument, Command, Option } from 'commander'
import { registerAdminCommands } from '@albaz/admin-cli'
import type { RegisterAdminCommandsOptions } from '@albaz/admin-cli'

import { version } from '../package.json'
import type { DevOptions } from './commands/dev'
import type { Options as PreviewOptions } from './commands/preview'
import {
  completionCandidates,
  formatCompletionCandidates,
  generateCompletionScript,
} from './completion'
import type { CompletionShell } from './completion'

interface GlobalOptions {
  config?: string
  dataDir?: string
}

const globalOptionsFor = (command: Command): GlobalOptions =>
  command.optsWithGlobals() as GlobalOptions

const projectOptionsFor = (command: Command) => {
  const { config } = globalOptionsFor(command)
  return { configFile: config }
}

const runBuild = async (command: Command) =>
  (await import('./commands/build')).build(projectOptionsFor(command))

const runDev = async (
  options: DevOptions,
  command: Command,
) => (await import('./commands/dev')).dev({
  ...options,
  ...projectOptionsFor(command),
  dataDir: globalOptionsFor(command).dataDir,
})

const runExport = async (command: Command) =>
  (await import('./commands/export')).exportSite(projectOptionsFor(command))

const runPreview = async (
  options: PreviewOptions,
  command: Command,
) => (await import('./commands/preview')).preview({
  ...options,
  ...projectOptionsFor(command),
  dataDir: globalOptionsFor(command).dataDir,
})

const resolveProjectDataDir = async (command: Command) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const config = await createProjectConfigLoader(
    projectOptionsFor(command),
  ).load()
  return config.data.localDir
}

const hostOption = () => new Option('--host <host>', 'hostname')
  .default('localhost')

const portOption = (defaultPort: number) => new Option('-p, --port <port>', 'port number')
  .argParser(str => parseInt(str))
  .default(defaultPort)

const dataModeOption = (defaultMode: 'static' | 'direct') => new Option('--data-mode <mode>', 'data serving mode')
  .choices(['static', 'direct', 'proxy'])
  .default(defaultMode)

const dataDirOption = () => new Option('-d, --data-dir <path>', 'data directory')

const configOption = () => new Option(
  '-c, --config <file>',
  'Albaz project config file',
)

const distModeOption = () => new Option('--dist-mode <mode>', 'dist mode')
  .choices(['prebuilt', 'local', 'vite', 'auto'])
  .default('auto')

export interface CreateCliOptions {
  admin?: RegisterAdminCommandsOptions
  writeOutput?(text: string): void
}

export const createCli = ({
  admin,
  writeOutput = text => process.stdout.write(text),
}: CreateCliOptions = {}) => {
  const cli = new Command()
    .name('albaz')
    .description('Albaz CLI')
    .version(version)
    .addOption(dataDirOption())
    .addOption(configOption())
    .exitOverride()

  cli
    .command('dev')
    .description('start dev server')
    .addOption(hostOption())
    .addOption(portOption(1800))
    .addOption(dataModeOption('static'))
    .action(runDev)

  cli
    .command('build')
    .description('build production assets')
    .action((_options, command: Command) => runBuild(command))

  cli
    .command('preview')
    .description('locally preview production build')
    .addOption(hostOption())
    .addOption(portOption(1801))
    .addOption(dataModeOption('direct'))
    .addOption(distModeOption())
    .action(runPreview)

  cli
    .command('export')
    .description('export static site from prebuilt dist')
    .action((_options, command: Command) => runExport(command))

  registerAdminCommands(cli, {
    ...admin,
    resolveDataDir: admin?.resolveDataDir ?? resolveProjectDataDir,
  })

  cli
    .command('completion')
    .description('generate shell completion script')
    .addArgument(
      new Argument('<shell>', 'shell type').choices(['bash', 'zsh']),
    )
    .action((shell: CompletionShell) => {
      writeOutput(generateCompletionScript(shell))
    })

  cli
    .command('__complete', { hidden: true })
    .argument('<cursor-index>')
    .argument('[words...]')
    .action((cursorIndex: string, words: string[] = []) => {
      const index = Number.parseInt(cursorIndex, 10)
      if (! Number.isSafeInteger(index) || index < 0) return
      const candidates = completionCandidates(cli, index, words)
      if (candidates.length) {
        writeOutput(formatCompletionCandidates(candidates))
      }
    })

  return cli
}
