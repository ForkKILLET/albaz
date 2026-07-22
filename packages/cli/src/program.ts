import { Command, Option } from 'commander'

import { version } from '../package.json'
import type { Options as PreviewOptions } from './commands/preview'
import type { ServeOptions } from './utils/serve'

const runBuild = async () => (await import('./commands/build')).build()
const runDev = async (options: ServeOptions) => (await import('./commands/dev')).dev(options)
const runExport = async () => (await import('./commands/export')).exportSite()
const runPreview = async (options: PreviewOptions) => (await import('./commands/preview')).preview(options)

const hostOption = () => new Option('--host <host>', 'hostname')
  .default('localhost')

const portOption = (defaultPort: number) => new Option('-p, --port <port>', 'port number')
  .argParser(str => parseInt(str))
  .default(defaultPort)

const dataModeOption = (defaultMode: 'static' | 'direct') => new Option('--data-mode <mode>', 'data serving mode')
  .choices(['static', 'direct', 'proxy'])
  .default(defaultMode)

const dataDirOption = () => new Option('-d, --data-dir <path>', 'data directory')

const distModeOption = () => new Option('--dist-mode <mode>', 'dist mode')
  .choices(['prebuilt', 'local', 'vite', 'auto'])
  .default('auto')

export const createCli = () => {
  const cli = new Command()
    .name('albaz')
    .description('Albaz CLI')
    .version(version)
    .exitOverride()

  cli
    .command('dev')
    .description('start dev server')
    .addOption(hostOption())
    .addOption(portOption(1800))
    .addOption(dataModeOption('static'))
    .addOption(dataDirOption())
    .action(runDev)

  cli
    .command('build')
    .description('build production assets')
    .action(runBuild)

  cli
    .command('preview')
    .description('locally preview production build')
    .addOption(hostOption())
    .addOption(portOption(1801))
    .addOption(dataModeOption('direct'))
    .addOption(dataDirOption())
    .addOption(distModeOption())
    .action(runPreview)

  cli
    .command('export')
    .description('export static site from prebuilt dist')
    .action(runExport)

  return cli
}
