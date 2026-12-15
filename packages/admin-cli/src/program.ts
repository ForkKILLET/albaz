import { Command, Option } from '@commander-js/extra-typings'
import { ManifestMediaType } from '@albaz/schema'
import type {
  InferOptions,
  OptionValues,
} from '@commander-js/extra-typings'

import { version } from '../package.json'
import type { AdminCliIo, CommandContext } from './context'
import { nodeIo } from './context'
import { AdminCliError } from './errors'
import type { GitCommitResult } from '@albaz/admin-git'
import type {
  UpdatePostOptions,
} from './commands/update'
import type { CreatePostOptions } from './commands/create'
import type { EditPostOptions, EditorRunner } from './commands/edit'
import type { GetPostOptions, ListPostsOptions } from './commands/read'
import type { PagerRunner } from './pager'
import type { PromptRunner } from './prompt'
import type { PostReference } from './reference'
import { postReferenceFromCli } from './reference'
import type { SelectRunner } from './select'

export { listPostSelectorCompletions } from './completion'
export { POST_FIELDS } from './post-fields'
export type {
  SelectChoice,
  SelectRequest,
  SelectRunner,
} from './select'

interface AdminOptionReader {
  optsWithGlobals(): {
    dataDir?: string
    fields?: string
    json?: boolean
    commit?: boolean
    message?: string
  }
}

interface UnknownOptionReader {
  optsWithGlobals(): OptionValues
}

export type DataDirResolver = (
  command: UnknownOptionReader,
) => string | undefined | Promise<string | undefined>

export type CommitResolver = (command: UnknownOptionReader) => boolean | undefined | Promise<boolean | undefined>
export type DeploymentResolver = (command: UnknownOptionReader, signal?: AbortSignal) => string | undefined | Promise<string | undefined>
export type PublishConfigResolver = (command: UnknownOptionReader) => import('./commands/publish').PublishConfiguration | undefined | Promise<import('./commands/publish').PublishConfiguration | undefined>

export interface RegisterAdminCommandsOptions {
  io?: AdminCliIo
  resolveDataDir?: DataDirResolver
  resolveDraftDirectory?: DataDirResolver
  resolveDeployment?: DeploymentResolver
  resolvePublish?: PublishConfigResolver
  resolveCommit?: CommitResolver
  editorRunner?: EditorRunner
  pagerRunner?: PagerRunner
  promptRunner?: PromptRunner
  selectRunner?: SelectRunner
}

export type CreateAdminCliOptions = RegisterAdminCommandsOptions

export type RegisteredAdminCommand<
  Args extends unknown[],
  Opts extends OptionValues,
  GlobalOpts extends OptionValues,
> = Command<
  Args,
  InferOptions<InferOptions<InferOptions<
    InferOptions<Opts, '-j, --json', undefined, undefined, false>,
    '--commit', undefined, undefined, false>,
    '--no-commit', undefined, undefined, false>, '--message <message>', undefined, undefined, false>,
  GlobalOpts
>

const contextFor = async (
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
): Promise<CommandContext> => {
  const { dataDir, json, commit, message } = command.optsWithGlobals()
  return {
    dataDir: dataDir ?? await resolveDataDir?.(command) ?? '.',
    json: json ?? false,
    color: io.color ?? false,
    isTTY: io.isTTY ?? false,
    shouldCommit: async () => commit ?? (message !== undefined || (await resolveCommit?.(command) ?? false)),
    commitMessage: message,
    writeText: text => io.writeOutput(text),
    writeError: text => io.writeError(text),
    write: (value, humanReadable) => {
      const mutation = value as { gitCommit?: GitCommitResult } | null
      const gitCommit = mutation?.gitCommit
      const summary = gitCommit?.state === 'committed'
        ? `\nGit commit: ${gitCommit.hash?.slice(0, 12)} ${gitCommit.message}`
        : gitCommit ? '\nGit commit: no changes' : ''
      io.writeOutput(json ? `${JSON.stringify(value, null, 2)}\n` : `${humanReadable.replace(/\n*$/, '')}${summary}\n`)
    },
  }
}

const runValidate = async (
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
) => (await import('./commands/read')).validateBlog(
  await contextFor(command, io, resolveDataDir),
)

const runBlogOverview = async (
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
) => (await import('./commands/read')).showBlogOverview(
  await contextFor(command, io, resolveDataDir),
)

const runPostList = async (
  options: ListPostsOptions,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
) => (await import('./commands/read')).listPosts(
  await contextFor(command, io, resolveDataDir),
  options,
)

const runPostGet = async (
  reference: PostReference,
  options: GetPostOptions,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  pagerRunner?: PagerRunner,
) => (await import('./commands/read')).getPost(
  await contextFor(command, io, resolveDataDir),
  reference,
  {
    ...options,
    fields: command.optsWithGlobals().fields,
  },
  pagerRunner,
)

const runPostEdit = async (
  reference: PostReference,
  options: EditPostOptions,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  editorRunner?: EditorRunner,
  pagerRunner?: PagerRunner,
  resolveCommit?: CommitResolver,
  resolveDraftDirectory?: DataDirResolver,
  selectRunner?: SelectRunner,
) => (await import('./commands/edit')).editPost(
  { ...await contextFor(command, io, resolveDataDir, resolveCommit), draftDirectory: await resolveDraftDirectory?.(command) },
  reference,
  options,
  editorRunner,
  pagerRunner,
  selectRunner,
)

const runSetBlogTitle = async (
  title: string,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/write')).setBlogTitle(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  title,
)

const runSetBlogFavicon = async (
  favicon: string | null,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/write')).setBlogFavicon(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  favicon,
)

const runSetBlogFooter = async (
  html: string,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/write')).setBlogFooter(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  html,
)

const runUnsetBlogFooter = async (
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/write')).unsetBlogFooter(
  await contextFor(command, io, resolveDataDir, resolveCommit),
)

const runPostCreate = async (
  options: CreatePostOptions,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  promptRunner?: PromptRunner,
  editorRunner?: EditorRunner,
  resolveCommit?: CommitResolver,
  resolveDraftDirectory?: DataDirResolver,
  selectRunner?: SelectRunner,
) => (await import('./commands/create')).createPost(
  { ...await contextFor(command, io, resolveDataDir, resolveCommit), draftDirectory: await resolveDraftDirectory?.(command) },
  options,
  promptRunner,
  editorRunner,
  selectRunner,
)

const runPostUpdate = async (
  reference: PostReference,
  options: UpdatePostOptions,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  promptRunner?: PromptRunner,
  selectRunner?: SelectRunner,
  resolveCommit?: CommitResolver,
) => (await import('./commands/update')).updatePost(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  reference,
  options,
  promptRunner,
  selectRunner,
)

const runPostRemove = async (
  reference: PostReference,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/write')).removePost(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  reference,
)

const runContentStatus = async (
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
) => (await import('./commands/sync')).showContentStatus(
  await contextFor(command, io, resolveDataDir),
)

const runContentSync = async (
  reference: PostReference | undefined,
  command: AdminOptionReader,
  io: AdminCliIo,
  resolveDataDir?: DataDirResolver,
  resolveCommit?: CommitResolver,
) => (await import('./commands/sync')).syncContent(
  await contextFor(command, io, resolveDataDir, resolveCommit),
  reference,
)

const mediaTypeOption = () => new Option(
  '--media-type <type>',
  'content media type',
).choices(ManifestMediaType.options)

const postIdOption = () => new Option(
  '--id <id>',
  'select by stable post id',
)

export const registerAdminCommands = <
  Args extends unknown[],
  Opts extends OptionValues & {
    json?: never
  },
  GlobalOpts extends OptionValues,
>(
  cli: Command<Args, Opts, GlobalOpts>,
  {
    io = nodeIo,
    resolveDataDir,
    resolveDraftDirectory,
    resolveDeployment,
    resolvePublish,
    resolveCommit,
    editorRunner,
    pagerRunner,
    promptRunner,
    selectRunner,
  }: RegisterAdminCommandsOptions = {},
): RegisteredAdminCommand<Args, Opts, GlobalOpts> => {
  const adminCli = cli.addOption(
    new Option('-j, --json', 'output machine-readable JSON'),
  )
    .option('--commit', 'commit successful data mutations to Git')
    .option('--no-commit', 'do not commit data mutations')
    .option('--message <message>', 'Git commit message (implies --commit)')

  adminCli
    .command('validate')
    .description('validate the manifest and referenced content')
    .action((_options, command) =>
      runValidate(command, io, resolveDataDir))

  adminCli
    .command('status')
    .description('show content synchronization status')
    .option('-d, --deployed', 'compare with the deployed data')
    .option('--endpoint <url>', 'deployed data endpoint')
    .option('--verify', 'verify actual remote content revisions')
    .option('-g, --git', 'show Git working tree and branch status')
    .action(async (options, command) => {
      if (options.git) {
        const { showGitStatus } = await import('./commands/git')
        if (options.deployed || options.endpoint || options.verify) {
          throw new AdminCliError('status_option_conflict', 'Use --git or --deployed for this query, not both')
        }
        return showGitStatus(await contextFor(command, io, resolveDataDir))
      }
      if (! options.deployed && ! options.endpoint && ! options.verify) return runContentStatus(command, io, resolveDataDir)
      const { deploymentStatus } = await import('./commands/deployment')
      await deploymentStatus(await contextFor(command, io, resolveDataDir), options, () => resolveDeployment?.(command))
    })

  adminCli
    .command('log')
    .description('show Git history of the data directory')
    .option('-n, --limit <count>', 'maximum number of commits', '20')
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print directly')
    .action(async (options, command) => {
      const { showGitLog, parseLimit } = await import('./commands/git')
      return showGitLog(await contextFor(command, io, resolveDataDir), { ...options, limit: parseLimit(options.limit) }, pagerRunner)
    })

  adminCli
    .command('sync')
    .description('record current content revisions')
    .action((_options, command) =>
      runContentSync(undefined, command, io, resolveDataDir, resolveCommit))

  adminCli
    .command('publish')
    .description('publish prepared blog data (supported method: git)')
    .addOption(new Option('--using <method>', 'publishing method').choices(['git']))
    .option('--remote <name>', 'Git remote (defaults to upstream)')
    .option('--branch <name>', 'remote branch (defaults to upstream)')
    .option('--endpoint <url>', 'deployed data endpoint for confirmation')
    .option('--dry-run', 'preview without pushing')
    .option('--wait', 'wait for the published data to become available')
    .option('--timeout <seconds>', 'maximum deployment wait time in seconds', '120')
    .action(async (options, command) => {
      const { publishBlog } = await import('./commands/publish')
      return publishBlog(await contextFor(command, io, resolveDataDir), options, await resolvePublish?.(command), signal => resolveDeployment?.(command, signal))
    })

  const blog = adminCli
    .command('blog')
    .description('inspect and mutate blog metadata')
    .action((_options, command) =>
      runBlogOverview(command, io, resolveDataDir))

  const blogSet = blog
    .command('set')
    .description('set blog metadata')

  blogSet
    .command('title')
    .description('change the blog title')
    .argument('<title>', 'new blog title')
    .action((title, _options, command) =>
      runSetBlogTitle(title, command, io, resolveDataDir, resolveCommit))

  blogSet
    .command('favicon')
    .description('set the blog favicon')
    .argument('<path-or-url>', 'data-relative path, site-root path or HTTP(S) URL')
    .action((favicon, _options, command) =>
      runSetBlogFavicon(favicon, command, io, resolveDataDir, resolveCommit))

  blogSet
    .command('footer')
    .description('set the trusted HTML blog footer')
    .argument('<html>', 'trusted footer HTML')
    .action((html, _options, command) =>
      runSetBlogFooter(html, command, io, resolveDataDir, resolveCommit))

  const blogUnset = blog
    .command('unset')
    .description('remove optional blog metadata')

  blogUnset
    .command('favicon')
    .description('remove the blog favicon')
    .action((_options, command) =>
      runSetBlogFavicon(null, command, io, resolveDataDir, resolveCommit))

  blogUnset
    .command('footer')
    .description('remove the blog footer')
    .action((_options, command) =>
      runUnsetBlogFooter(command, io, resolveDataDir, resolveCommit))

  const post = adminCli
    .command('post')
    .description('inspect and mutate posts')
    .option(
      '-f, --fields <fields>',
      'post fields to display, separated by commas',
    )
    .option('-d, --deployed', 'compare with the deployed data')
    .option('--changed', 'show only deployment differences')
    .option('--verify', 'verify actual remote content revisions')
    .option('--endpoint <url>', 'deployed data endpoint')
    .action(async (options, command) => {
      if (! options.deployed && ! options.changed && ! options.verify && ! options.endpoint && ! options.fields?.split(',').some(field => field.trim() === 'deployment')) return runPostList(options, command, io, resolveDataDir)
      const { listDeployedPosts } = await import('./commands/deployment')
      await listDeployedPosts(await contextFor(command, io, resolveDataDir), options, () => resolveDeployment?.(command))
    })

  post
    .command('diff')
    .description('show differences from the deployed or committed post')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .option('--endpoint <url>', 'deployed data endpoint')
    .option('--ref <ref>', 'compare against a local Git commit or ref')
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print directly without a pager')
    .action(async (routePath, options, command) => {
      const context = await contextFor(command, io, resolveDataDir)
      const reference = postReferenceFromCli(routePath, options.id)
      if (options.ref !== undefined && options.endpoint !== undefined) throw new AdminCliError('diff_option_conflict', 'Use --ref or --endpoint, not both')
      if (options.ref !== undefined) return (await import('./commands/git')).diffGitPost(context, reference, { ...options, ref: options.ref }, pagerRunner)
      return (await import('./commands/deployment')).diffDeployedPost(context, reference, options, () => resolveDeployment?.(command), pagerRunner)
    })

  post
    .command('log')
    .description('show Git history of a post by its stable ID')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .option('-n, --limit <count>', 'maximum number of commits', '20')
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print directly')
    .action(async (routePath, options, command) => {
      const { showPostLog, parseLimit } = await import('./commands/git')
      return showPostLog(await contextFor(command, io, resolveDataDir), postReferenceFromCli(routePath, options.id), { ...options, limit: parseLimit(options.limit) }, pagerRunner)
    })

  post
    .command('get')
    .description('print one post and its content')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print directly without a pager')
    .configureHelp({ showGlobalOptions: true })
    .action((routePath, options, command) =>
      runPostGet(
        postReferenceFromCli(routePath, options.id),
        options,
        command,
        io,
        resolveDataDir,
        pagerRunner,
      ))

  post
    .command('edit')
    .description('edit post content with a text editor')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .option('--editor <command>', 'editor command')
    .option('--resume-draft', 'resume an existing shared draft')
    .option('--ignore-draft', 'edit the saved article without modifying its existing draft')
    .option('--draft-only', 'keep the result as a draft without saving the article')
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print the diff without a pager')
    .addOption(mediaTypeOption())
    .action((routePath, options, command) =>
      runPostEdit(
        postReferenceFromCli(routePath, options.id),
        options,
        command,
        io,
        resolveDataDir,
        editorRunner,
        pagerRunner,
        resolveCommit,
        resolveDraftDirectory,
        selectRunner,
      ))

  post
    .command('create')
    .description('create a post and its content file')
    .option('--resume-draft', 'resume the shared new-post draft')
    .option('--ignore-draft', 'start from scratch without modifying the existing draft')
    .option('--draft-only', 'keep the new article as a draft')
    .option('-i, --interactive', 'prompt for missing fields and edit new content')
    .option('--title <title>', 'post title')
    .option('--summary <summary>', 'post summary')
    .option('--tag <tag...>', 'post tags')
    .option('--route-path <path>', 'public route path')
    .option('--content-path <path>', 'content path under the data directory')
    .option('--content-file <file>', 'UTF-8 source file to read')
    .addOption(mediaTypeOption())
    .option('--created-at <datetime>', 'creation time as an ISO datetime')
    .option('--editor <command>', 'editor command for interactive content')
    .action((options, command) =>
      runPostCreate(
        options,
        command,
        io,
        resolveDataDir,
        promptRunner,
        editorRunner,
        resolveCommit,
        resolveDraftDirectory,
        selectRunner,
      ))

  post
    .command('update')
    .description('update post metadata or content without moving content.path')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .option('-i, --interactive', 'select and edit post metadata')
    .option('--title <title>', 'new post title')
    .option('--summary <summary>', 'new post summary')
    .addOption(new Option('--tag <tag...>', 'replace all post tags').conflicts('clearTags'))
    .addOption(new Option('--clear-tags', 'replace post tags with an empty list').conflicts('tag'))
    .option('--route-path <path>', 'new public route path')
    .option('--content-file <file>', 'UTF-8 source file to read')
    .addOption(mediaTypeOption())
    .action((routePath, options, command) =>
      runPostUpdate(
        postReferenceFromCli(routePath, options.id),
        options,
        command,
        io,
        resolveDataDir,
        promptRunner,
        selectRunner,
        resolveCommit,
      ))

  post
    .command('move')
    .description('move content and maintain Markdown links')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .requiredOption('--to <path>', 'new content path under the data directory')
    .option('--dry-run', 'show changes without writing files')
    .option('--pager <command>', 'pager command')
    .option('--no-pager', 'print the diff directly')
    .action(async (routePath, options, command) =>
      (await import('./commands/move')).movePost(
        await contextFor(command, io, resolveDataDir, resolveCommit),
        postReferenceFromCli(routePath, options.id), options, pagerRunner,
      ))

  post
    .command('remove')
    .description('remove a post from the manifest and retain its content file')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .action((routePath, options, command) =>
      runPostRemove(
        postReferenceFromCli(routePath, options.id),
        command,
        io,
        resolveDataDir,
        resolveCommit,
      ))

  post
    .command('sync')
    .description('record the current revision of one post content file')
    .argument('[route-path]', 'current public route path')
    .addOption(postIdOption())
    .action((routePath, options, command) =>
      runContentSync(
        postReferenceFromCli(routePath, options.id),
        command,
        io,
        resolveDataDir,
        resolveCommit,
      ))

  return adminCli
}

export const createAdminCli = (options: CreateAdminCliOptions = {}) => {
  const cli = new Command()
    .name('albaz-admin')
    .description('Manage Albaz blog data')
    .version(version)
    .addOption(new Option('-D, --data-dir <path>', 'blog data directory'))
    .exitOverride()

  return registerAdminCommands(cli, options)
}
