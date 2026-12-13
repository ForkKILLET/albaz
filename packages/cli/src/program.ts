import { Argument, Command, Option } from '@commander-js/extra-typings'
import type { OptionValues } from '@commander-js/extra-typings'
import {
  listPostSelectorCompletions,
  POST_FIELDS,
  registerAdminCommands,
} from '@albaz/admin-cli'
import { discoverDataEndpoint } from '@albaz/admin-core'
import type { RegisterAdminCommandsOptions } from '@albaz/admin-cli'

import { version } from '../package.json'
import type { DevOptions } from './commands/dev'
import type { Options as PreviewOptions } from './commands/preview'
import {
  completionCandidates,
  formatCompletionCandidates,
  generateCompletionScript,
} from './completion'
import type {
  ArgumentCompletionProvider,
  OptionCompletionProvider,
} from './completion'

type GlobalOptions = {
  config?: string
  dataDir?: string
  json?: boolean
  commit?: boolean
  message?: string
}

interface GlobalOptionReader {
  optsWithGlobals(): GlobalOptions
}

interface UnknownOptionReader {
  optsWithGlobals(): OptionValues
}

const globalOptionsFor = (command: GlobalOptionReader) =>
  command.optsWithGlobals()

const projectOptionsFor = (command: GlobalOptionReader) => {
  const { config } = globalOptionsFor(command)
  return { configFile: config }
}

const runBuild = async (command: GlobalOptionReader) =>
  (await import('./commands/build')).build(projectOptionsFor(command))

const runDev = async (
  options: DevOptions,
  command: GlobalOptionReader,
) => (await import('./commands/dev')).dev({
  ...options,
  ...projectOptionsFor(command),
  dataDir: globalOptionsFor(command).dataDir,
})

const runExport = async (command: GlobalOptionReader) =>
  (await import('./commands/export')).exportSite(projectOptionsFor(command))

const runPreview = async (
  options: PreviewOptions,
  command: GlobalOptionReader,
) => (await import('./commands/preview')).preview({
  ...options,
  ...projectOptionsFor(command),
  dataDir: globalOptionsFor(command).dataDir,
})

const runAdmin = async (options: { port: number, dev?: boolean }, command: GlobalOptionReader, writeOutput: (text: string) => void) => {
  const { config, dataDir, commit, message, json } = globalOptionsFor(command)
  return (await import('./commands/admin')).admin({
    ...options, configFile: config, dataDir, commit, message, json,
  }, writeOutput)
}

const resolveProjectDataDir = async (command: UnknownOptionReader) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const { config } = command.optsWithGlobals()
  const projectConfig = await createProjectConfigLoader(
    {
      configFile: typeof config === 'string' ? config : undefined,
    },
  ).load()
  return projectConfig.data.localDir
}

const resolveProjectDraftDirectory = async (command: UnknownOptionReader) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const { config } = command.optsWithGlobals()
  return (await createProjectConfigLoader({ configFile: typeof config === 'string' ? config : undefined }).load()).drafts?.directory
}

const resolveProjectDeployment = async (command: UnknownOptionReader, signal?: AbortSignal) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const { config } = command.optsWithGlobals()
  const project = await createProjectConfigLoader({ configFile: typeof config === 'string' ? config : undefined }).load()
  if (project.deployment?.site) return discoverDataEndpoint(project.deployment.site, fetch, signal)
  return /^https?:\/\//i.test(project.data.endpoint) ? project.data.endpoint : undefined
}

const resolveProjectPublish = async (command: UnknownOptionReader) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const { config } = command.optsWithGlobals()
  const deployment = (await createProjectConfigLoader({ configFile: typeof config === 'string' ? config : undefined }).load()).deployment
  return deployment && 'using' in deployment ? deployment : undefined
}

const resolveProjectCommit = async (command: UnknownOptionReader) => {
  const { createProjectConfigLoader } = await import('./config/loader')
  const { config } = command.optsWithGlobals()
  const project = await createProjectConfigLoader({ configFile: typeof config === 'string' ? config : undefined }).load()
  return project.git?.autoCommit
}

const completionOptionValue = (
  words: readonly string[],
  cursorIndex: number,
  short: string,
  long: string,
): string | undefined => {
  const completed = words.slice(1, cursorIndex)
  let value: string | undefined

  for (let index = 0; index < completed.length; index += 1) {
    const word = completed[index]
    if (word === short || word === long) {
      value = completed[index + 1]
      index += 1
    }
    else if (word?.startsWith(`${long}=`)) {
      value = word.slice(long.length + 1)
    }
  }

  return value
}

const completePostArgument = (
  words: readonly string[],
  cursorIndex: number,
): ArgumentCompletionProvider => async ({ argument }) => {
  if (argument.name() !== 'route-path') return []

  try {
    const { createProjectConfigLoader } = await import('./config/loader')
    const dataDir = completionOptionValue(
      words,
      cursorIndex,
      '-D',
      '--data-dir',
    ) ?? (await createProjectConfigLoader({
      configFile: completionOptionValue(
        words,
        cursorIndex,
        '-c',
        '--config',
      ),
    }).load()).data.localDir ?? '.'
    return (await listPostSelectorCompletions(dataDir)).map(post => ({
      group: 'value',
      value: post.routePath,
      description: post.title,
    }))
  }
  catch {
    return []
  }
}

const completeOptionValue: OptionCompletionProvider = ({
  option,
  command,
  current,
}) => {
  if (option.long !== '--fields') return []

  const commaIndex = current.lastIndexOf(',')
  const prefix = commaIndex < 0 ? '' : current.slice(0, commaIndex + 1)
  const partial = current.slice(commaIndex + 1)
  const selected = new Set(
    current
      .slice(0, Math.max(0, commaIndex))
      .split(',')
      .filter(Boolean),
  )
  const descriptions: Record<(typeof POST_FIELDS)[number], string> = {
    id: 'stable post id',
    title: 'post title',
    summary: 'post summary',
    route: 'public route',
    content: 'content reference',
    createdAt: 'creation time',
    updatedAt: 'last update time',
    tags: 'post tags',
  }
  const available = command.name() === 'post' ? [...POST_FIELDS, 'deployment' as const] : POST_FIELDS
  return available
    .filter(field => ! selected.has(field) && field.startsWith(partial))
    .map(field => ({
      group: 'value',
      value: `${prefix}${field}`,
      description: field === 'deployment' ? 'online deployment status' : descriptions[field],
    }))
}

const hostOption = () => new Option('--host <host>', 'hostname')
  .default('localhost')

const portOption = (defaultPort: number) => new Option('-p, --port <port>', 'port number')
  .argParser(str => parseInt(str))
  .default(defaultPort)

const dataModeOption = (defaultMode: 'static' | 'direct') => new Option('--data-mode <mode>', 'data serving mode')
  .choices(['static', 'direct', 'proxy'])
  .default(defaultMode)

const dataDirOption = () => new Option('-D, --data-dir <path>', 'data directory')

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
    .option('--vite-root <dir>', 'Vite renderer directory (defaults to the current directory)')
    .action(runDev)

  cli
    .command('build')
    .description('build production assets')
    .action((_options, command) => runBuild(command))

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
    .action((_options, command) => runExport(command))

  const adminCli = registerAdminCommands(cli, {
    ...admin,
    resolveDataDir: admin?.resolveDataDir ?? resolveProjectDataDir,
    resolveDraftDirectory: admin?.resolveDraftDirectory ?? resolveProjectDraftDirectory,
    resolveDeployment: admin?.resolveDeployment ?? resolveProjectDeployment,
    resolvePublish: admin?.resolvePublish ?? resolveProjectPublish,
    resolveCommit: admin?.resolveCommit ?? resolveProjectCommit,
  })

  adminCli
    .command('admin')
    .description('start local management interface')
    .addOption(portOption(1802))
    .option('--dev', 'serve admin frontend with Vite development middleware')
    .action((options, command) => runAdmin(options, command, writeOutput))

  cli
    .command('completion')
    .description('generate shell completion script')
    .addArgument(
      new Argument('<shell>', 'shell type').choices(['bash', 'zsh']),
    )
    .action((shell) => {
      writeOutput(generateCompletionScript(shell))
    })

  adminCli
    .command('__complete', { hidden: true })
    .argument('<cursor-index>')
    .argument('[words...]')
    .action(async (cursorIndex, words = []) => {
      const index = Number.parseInt(cursorIndex, 10)
      if (! Number.isSafeInteger(index) || index < 0) return
      const candidates = await completionCandidates(adminCli, index, words, {
        completeArgument: completePostArgument(words, index),
        completeOption: completeOptionValue,
      })
      if (candidates.length) {
        writeOutput(formatCompletionCandidates(candidates))
      }
    })

  return adminCli
}
