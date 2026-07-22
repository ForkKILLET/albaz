import { Command, Option } from 'commander'

import { version } from '../package.json'
import type { AdminCliIo, CommandContext } from './context'
import { nodeIo } from './context'

export interface CreateAdminCliOptions {
  io?: AdminCliIo
}

const contextFor = (command: Command, io: AdminCliIo): CommandContext => {
  const { dataDir } = command.optsWithGlobals() as { dataDir: string }
  return {
    dataDir,
    writeJson: value => io.writeOutput(`${JSON.stringify(value, null, 2)}\n`),
  }
}

const runSnapshot = async (command: Command, io: AdminCliIo) =>
  (await import('./commands/read')).printSnapshot(contextFor(command, io))

const runValidate = async (command: Command, io: AdminCliIo) =>
  (await import('./commands/read')).validateBlog(contextFor(command, io))

const runPostList = async (command: Command, io: AdminCliIo) =>
  (await import('./commands/read')).listPosts(contextFor(command, io))

const runPostGet = async (id: string, command: Command, io: AdminCliIo) =>
  (await import('./commands/read')).getPost(contextFor(command, io), id)

export const createAdminCli = ({ io = nodeIo }: CreateAdminCliOptions = {}): Command => {
  const cli = new Command()
    .name('albaz-admin')
    .description('Manage Albaz blog data')
    .version(version)
    .addOption(new Option('-d, --data-dir <path>', 'blog data directory').default('.'))
    .exitOverride()

  cli
    .command('snapshot')
    .description('print the blog manifest and its revision as JSON')
    .action((_options, command: Command) => runSnapshot(command, io))

  cli
    .command('validate')
    .description('validate the manifest and referenced content')
    .action((_options, command: Command) => runValidate(command, io))

  const post = cli
    .command('post')
    .description('inspect and mutate posts')

  post
    .command('list')
    .description('list post metadata and the manifest revision')
    .action((_options, command: Command) => runPostList(command, io))

  post
    .command('get')
    .description('print one post and its content')
    .argument('<id>', 'stable post id')
    .action((id: string, _options, command: Command) => runPostGet(id, command, io))

  return cli
}
