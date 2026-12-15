import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { ContentDependency, MANIFEST_PATH, ManifestRelativePath, ManifestV1 } from '@albaz/schema'
import { revisionOf, metadataDifferences, postDependencyPaths } from '@albaz/admin-core'
import type { BlogReader, PendingVersionCommit, PendingVersionFile, VersionControlAdapter, VersionedFileStatus, VersionControlStatus, VersionCommit, VersionCommitResult, PostVersionCommit } from '@albaz/admin-core'
import type { CommitVersions, FileStaging, ManifestPostV1 } from '@albaz/schema'
import { commitPartial, indexEntry, selectVersions } from './partial'
import type { CommitChanges, CommitFile } from '@albaz/admin-core/models'
import { GitAdapterError } from './errors'
import { suggestCommitMessage } from './mutation'
import { assetMessage, isRepositoryFile, localFavicon } from './blog-files'

const execute = promisify(execFile)

export const git = async (cwd: string, args: readonly string[], signal?: AbortSignal, input?: string | Buffer, index?: string, gitDir?: string): Promise<Buffer> => {
  // Resolve the repository from the data directory, not an inherited Git index.
  const env = { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' }
  if (signal) Object.assign(env, { GIT_TERMINAL_PROMPT: '0' })
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX', 'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']) {
    delete (env as NodeJS.ProcessEnv)[key]
  }
  if (index) Object.assign(env, { GIT_INDEX_FILE: index })
  if (gitDir) Object.assign(env, { GIT_DIR: gitDir, GIT_WORK_TREE: cwd })
  const execution = execute('git', [...(args[0] === 'check-ignore' ? [] : ['--literal-pathspecs']), '-C', cwd, ...args], {
    env, signal, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024,
  })
  if (input !== undefined) execution.child.stdin?.end(input)
  const { stdout } = await execution
  return stdout
}

export const messageOf = (cause: unknown): string => {
  if (cause && typeof cause === 'object' && 'stderr' in cause && Buffer.isBuffer(cause.stderr)) {
    return cause.stderr.toString('utf8').trim() || String(cause)
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export const exitCodeIs = (cause: unknown, code: number): boolean =>
  typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === code

export type GitFileStatus = VersionedFileStatus
export type GitStatus = VersionControlStatus
export type GitCommit = VersionCommit
export type GitCommitResult = VersionCommitResult

const staged = (file: GitFileStatus) => ! [' ', '.', '?'].includes(file.index)
const isAbsent = (cause: unknown) => typeof cause === 'object' && cause !== null && 'code' in cause
  && (cause.code === 'ENOENT' || cause.code === 'ENOTDIR')

export class GitAdapter implements VersionControlAdapter {
  readonly root: string
  readonly dataRoot: string

  private constructor(root: string, dataRoot: string) {
    this.root = root
    this.dataRoot = dataRoot
  }

  static async open(dataDir: string): Promise<GitAdapter> {
    try {
      const dataRoot = await fs.realpath(dataDir)
      const root = (await git(dataRoot, ['rev-parse', '--show-toplevel'])).toString('utf8').trimEnd()
      return new GitAdapter(await fs.realpath(root), dataRoot)
    }
    catch (cause) {
      throw new GitAdapterError('git_repository_unavailable', `Cannot open Git repository for ${dataDir}: ${messageOf(cause)}`, { cause })
    }
  }

  private async run(args: readonly string[]): Promise<Buffer> {
    try { return await git(this.root, args) }
    catch (cause) { throw new GitAdapterError('git_failed', messageOf(cause), { cause }) }
  }

  private async text(args: readonly string[]): Promise<string> {
    return (await this.run(args)).toString('utf8').trimEnd()
  }

  private get scope(): string {
    return path.relative(this.root, this.dataRoot).split(path.sep).join('/') || '.'
  }

  repoPath(contentPath: string): string {
    return path.posix.join(this.scope, ManifestRelativePath.parse(contentPath))
  }

  private dataPath(repoPath: string): string {
    return path.posix.relative(this.scope, repoPath)
  }

  async pathsMatchingIgnoreRules(paths: readonly string[], previewRoot?: string): Promise<Set<string>> {
    if (! paths.length) return new Set()
    // The picker uses ignore rules for visibility even when a file is tracked.
    const input = paths.map(file => `./${this.repoPath(file)}\0`).join('')
    try {
      const gitDir = previewRoot ? await this.text(['rev-parse', '--absolute-git-dir']) : undefined
      const output = await git(previewRoot ?? this.root, ['check-ignore', '--no-index', '-z', '--stdin'], undefined, input, undefined, gitDir)
      return new Set(output.toString('utf8').split('\0').filter(Boolean).map(file => this.dataPath(file.slice(2))))
    }
    catch (cause) {
      if (exitCodeIs(cause, 1)) return new Set()
      throw new GitAdapterError('git_failed', messageOf(cause), { cause })
    }
  }

  async status(): Promise<GitStatus> {
    const output = await this.run(['status', '--porcelain=v2', '--branch', '--ahead-behind', '-z', '--no-renames', '--untracked-files=all', '--', this.scope])
    const status: GitStatus = { root: this.root, branch: null, head: null, upstream: null, ahead: null, behind: null, files: [], clean: true }
    for (const record of output.toString('utf8').split('\0')) {
      if (record.startsWith('# branch.oid ')) {
        const hash = record.slice(13)
        status.head = hash === '(initial)' ? null : hash
      }
      else if (record.startsWith('# branch.head ')) {
        const branch = record.slice(14)
        status.branch = branch === '(detached)' ? null : branch
      }
      else if (record.startsWith('# branch.upstream ')) status.upstream = record.slice(18)
      else if (record.startsWith('# branch.ab ')) {
        const [ahead, behind] = record.slice(12).split(' ')
        status.ahead = Number(ahead)
        status.behind = Math.abs(Number(behind))
      }
      else if (record.startsWith('? ')) status.files.push({ path: this.dataPath(record.slice(2)), index: '?', worktree: '?' })
      else if (record.startsWith('1 ') || record.startsWith('u ')) {
        const fields = record.split(' ')
        const file = fields.slice(record.startsWith('1 ') ? 8 : 10).join(' ')
        status.files.push({ path: this.dataPath(file), index: fields[1][0], worktree: fields[1][1] })
      }
    }
    status.clean = status.files.length === 0
    return status
  }

  private async changes(paths: readonly string[]): Promise<GitFileStatus[]> {
    if (! paths.length) return []
    const output = await this.run(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...paths.map(file => this.repoPath(file))])
    const changes = output.toString('utf8').split('\0').filter(Boolean).map(record => ({
      path: this.dataPath(record.slice(3)), index: record[0], worktree: record[1],
    }))
    if (changes.some(change => ! paths.includes(change.path))) {
      throw new GitAdapterError('git_path_invalid', 'Git changes extend beyond the requested file paths')
    }
    return changes
  }

  async assertNoOperation(): Promise<void> {
    for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer']) {
      const filename = await this.text(['rev-parse', '--git-path', name])
      try { await fs.access(path.resolve(this.root, filename)) }
      catch (cause) {
        if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'ENOENT') continue
        throw cause
      }
      throw new GitAdapterError('git_operation_in_progress', 'Finish the Git merge, rebase or other operation before committing with Albaz')
    }
  }

  async assertFilePath(file: string): Promise<void> {
    const target = path.join(this.root, this.repoPath(file))
    let candidate = target
    while (true) {
      try {
        if (await fs.realpath(candidate) !== candidate) throw new GitAdapterError('git_path_alias', `Cannot commit a symlinked path: ${file}`)
        if (candidate === target && ! (await fs.stat(target)).isFile()) throw new GitAdapterError('git_path_invalid', `Cannot commit a non-file path: ${file}`)
        break
      }
      catch (cause) {
        if (typeof cause !== 'object' || cause === null || ! ('code' in cause) || cause.code !== 'ENOENT') throw cause
        candidate = path.dirname(candidate)
      }
    }
    if (file.split('/').includes('.git')) throw new GitAdapterError('git_path_invalid', `Invalid Git path: ${file}`)
    // A nested repository or submodule needs its own adapter; never stage its directory.
    const tracked = await this.run(['ls-files', '--stage', '-z', '--', this.repoPath(file)])
    if (tracked.toString('utf8').split('\0').some(entry => entry.startsWith('160000 '))) {
      throw new GitAdapterError('git_path_invalid', `Cannot commit a Git submodule as content: ${file}`)
    }
    try {
      await git(this.root, ['check-ignore', '--', `./${this.repoPath(file)}`])
    }
    catch (cause) {
      if (exitCodeIs(cause, 1)) return
      throw new GitAdapterError('git_failed', messageOf(cause), { cause })
    }
    throw new GitAdapterError('git_ignored_path', `Git ignores ${file}`)
  }

  async prepare(paths: readonly string[], allowUnstaged: readonly string[] = []): Promise<Pick<GitStatus, 'head' | 'branch'>> {
    await this.assertNoOperation()
    const status = await this.status()
    if (! status.branch) throw new GitAdapterError('git_detached_head', 'Check out a branch before committing with Albaz')
    for (const file of paths) await this.assertFilePath(file)
    const dirty = (await this.changes(paths)).filter(file =>
      ! allowUnstaged.includes(file.path) || (file.index !== ' ' && file.index !== '?'),
    )
    if (dirty.length) throw new GitAdapterError('git_dirty_paths', `Commit or restore existing changes before this operation: ${dirty.map(file => file.path).join(', ')}`)
    return { head: status.head, branch: status.branch }
  }

  async commit(paths: readonly string[], message: string, expected: Pick<GitStatus, 'head' | 'branch'>, recheck?: () => Promise<void>): Promise<GitCommitResult> {
    await this.assertNoOperation()
    const status = await this.status()
    if (status.head !== expected.head || status.branch !== expected.branch) throw new GitAdapterError('git_head_changed', 'Git HEAD changed during the operation')
    const changed = await this.changes([...new Set(paths)])
    if (changed.some(staged)) throw new GitAdapterError('git_index_changed', 'Affected paths were staged during the operation')
    const files = changed.map(file => file.path)
    if (! files.length) return { state: 'unchanged', message, paths: [] }
    for (const file of files) await this.assertFilePath(file)
    const repoPaths = files.map(file => this.repoPath(file))
    await recheck?.()
    // An intent-to-add entry lets --only include a new file without staging its contents.
    const untracked = changed.filter(file => file.index === '?').map(file => this.repoPath(file.path))
    if (untracked.length) await this.run(['add', '-N', '--', ...untracked])
    await this.run(['commit', '--only', '-m', message, '--', ...repoPaths])
    return { state: 'committed', hash: await this.text(['rev-parse', 'HEAD']), message, paths: files }
  }

  private async worktreeRevision(file: string): Promise<string | null> {
    const target = path.join(this.root, this.repoPath(file))
    try {
      const stat = await fs.lstat(target)
      if (! stat.isFile()) throw new GitAdapterError('git_path_invalid', `Not a regular content file: ${file}`)
      return `${stat.mode}:${revisionOf(await fs.readFile(target))}`
    }
    catch (cause) {
      if (isAbsent(cause)) return null
      throw cause
    }
  }

  async workspacePatch(name: string): Promise<string> {
    // Git status, not the public content schema, defines the workspace file list.
    const parts = name.split('/')
    if (parts.some(part => ! part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
      throw new GitAdapterError('git_path_invalid', 'Invalid workspace path')
    }
    const status = await this.status()
    const file = status.files.find(entry => entry.path === name)
    if (! file) throw new GitAdapterError('git_file_missing', 'This file is no longer in the workspace changes')
    // Git diffs a symlink itself. Never traverse it or let --no-index compare a directory.
    let target = this.dataRoot
    for (const [index, part] of parts.entries()) {
      target = path.join(target, part)
      try {
        const stat = await fs.lstat(target)
        const valid = index === parts.length - 1 ? stat.isFile() || stat.isSymbolicLink() : stat.isDirectory()
        if (! valid) throw new GitAdapterError('git_path_invalid', 'Expected a workspace file')
      }
      catch (cause) {
        if (isAbsent(cause)) break // Deleted file or parent.
        throw cause
      }
    }
    return this.worktreePatch(status, file)
  }

  private async worktreePatch(status: GitStatus, file: GitFileStatus): Promise<string> {
    // Include unchanged lines so the review UI can expand the context without rereading the file.
    const flags = ['--no-ext-diff', '--no-textconv', '--no-renames', '--no-color', '--unified=33554432']
    const repoPath = path.posix.join(this.scope, file.path)
    if (! ['?', 'A'].includes(file.worktree) && status.head) {
      return (await this.run(['diff', ...flags, status.head, '--', repoPath])).toString('utf8')
    }
    try { return (await git(this.root, ['diff', '--no-index', ...flags, '--', '/dev/null', './' + repoPath])).toString('utf8') }
    catch (cause) {
      // --no-index exits 1 when the comparison has differences.
      if (exitCodeIs(cause, 1) && typeof cause === 'object' && cause !== null && 'stdout' in cause && Buffer.isBuffer(cause.stdout)) {
        return cause.stdout.toString('utf8')
      }
      throw new GitAdapterError('git_failed', messageOf(cause), { cause })
    }
  }

  async commitReviewed(files: PendingVersionFile[], message: string, expected: GitStatus, recheck: () => Promise<void>, versions?: CommitVersions): Promise<GitCommitResult> {
    const selected = selectVersions(files, versions)
    const paths = files.map(file => file.path)
    if (! files.some(file => file.staging)) return this.commit(paths, message, expected, recheck)
    for (const file of files) if (file.staging?.state === 'staged') selected.add(file.path)
    const hash = await commitPartial(this, expected, message, [], recheck, paths, selected)
    return { state: 'committed', hash, message, paths }
  }

  async commitRepositoryFile(path: string, expectedRevision: string, message = assetMessage(path, false), versions?: CommitVersions): Promise<GitCommitResult> {
    if (! isRepositoryFile(path)) throw new GitAdapterError('git_path_invalid', 'Not a managed repository file')
    const review = async () => {
      const status = await this.status()
      const files = status.files.filter(file => file.path === path)
      const plan = await this.pendingCommit({ ...status, files }, new Set(), message)
      if (! status.branch || plan.files[0]?.revision !== expectedRevision) {
        throw new GitAdapterError('git_commit_plan_stale', 'Repository file changed after review')
      }
      return { status, files: plan.files }
    }
    const { files, status } = await review()
    return this.commitReviewed(files, message, status, async () => { await review() }, versions)
  }

  async pendingCommit(status: GitStatus, managedPaths: ReadonlySet<string>, message: string, scope: 'workspace' | 'post' = 'workspace'): Promise<PendingVersionCommit> {
    const includePatches = scope === 'workspace'
    const files: PendingVersionFile[] = []
    const revisions: Array<string | null> = []
    const excluded: GitFileStatus[] = []
    for (const file of status.files) {
      const repositoryFile = scope === 'workspace' && isRepositoryFile(file.path)
      if (! repositoryFile && ! managedPaths.has(file.path)) { excluded.push(file); continue }
      try {
        if (file.index === 'U' || file.worktree === 'U' || status.files.some(other => other !== file && other.path === file.path)) {
          throw new GitAdapterError('git_path_invalid', 'Conflicting index entries')
        }
        await this.assertFilePath(file.path)
        const entry = staged(file) ? await indexEntry(this, file.path) : undefined
        const staging: FileStaging | undefined = ! staged(file) ? undefined :
          file.worktree === '.' ? { state: 'staged' } : { state: 'partial' }
        if (staging) staging.revision = revisionOf(JSON.stringify([status.branch, status.head, entry]))
        const revision = await this.worktreeRevision(file.path)
        const patch = includePatches ? await this.worktreePatch(status, file) : undefined
        if (staging?.state === 'partial' && includePatches) {
          const diff = async (...args: string[]) => (await this.run(['diff', '--no-renames', '--no-ext-diff', '--no-textconv',
            '--no-color', '--unified=33554432', ...args, '--', this.repoPath(file.path)])).toString()
          staging.stagedPatch = await diff('--cached')
          staging.unstagedPatch = await diff()
        }
        if (staging && ! isDeepStrictEqual(entry, await indexEntry(this, file.path))) {
          throw new GitAdapterError('git_commit_plan_stale', 'Staged changes changed while preparing the commit')
        }
        if (includePatches && revision !== await this.worktreeRevision(file.path)) throw new GitAdapterError('git_commit_plan_stale', 'Files changed while preparing the commit; review the latest changes')
        // A repository file can be committed independently, including a reviewed deletion.
        const standalone = repositoryFile || (! includePatches && revision !== null)
        files.push({ ...file, patch, staging, ...(standalone ? { revision: revisionOf(JSON.stringify([status.branch, status.head, file, revision, entry])) } : {}) })
        if (entry) revisions.push(entry.mode + ':' + entry.hash)
        revisions.push(revision)
      }
      catch (cause) {
        if (! (cause instanceof GitAdapterError) || ! ['git_path_invalid', 'git_path_alias', 'git_ignored_path'].includes(cause.code)) throw cause
        files.push({ ...file, blocked: 'unsupported' })
      }
    }
    const revision = revisionOf(JSON.stringify([status.branch, status.head, files, revisions]))
    return { branch: status.branch, revision, message, files, excluded }
  }

  async log(limit?: number, start?: string, file?: string): Promise<GitCommit[]> {
    const head = start ?? (await this.status()).head
    if (! head) return []
    const output = await this.run(['log', '--first-parent', '-z', '--format=%H%x00%aI%x00%s', ...(limit === undefined ? [] : [`--max-count=${limit}`]), '--end-of-options', head, '--', file ? this.repoPath(file) : this.scope])
    const parts = output.toString('utf8').split('\0')
    const commits: GitCommit[] = []
    for (let index = 0; index + 2 < parts.length; index += 3) {
      commits.push({ hash: parts[index], date: parts[index + 1], subject: parts[index + 2] })
    }
    return commits
  }

  async postLog(id: string, limit: number, start?: string): Promise<PostVersionCommit[]> {
    const history = await this.log(undefined, start)
    const commits: PostVersionCommit[] = []
    let newer: { commit: GitCommit, post?: ManifestPostV1, blob: string | null, dependencies: Map<string, string | null> } | undefined
    let manifestBlob: string | null | undefined
    let previousPost: ManifestPostV1 | undefined
    const record = (entry: NonNullable<typeof newer>, older?: ManifestPostV1, blob?: string | null, dependencies?: ReadonlyMap<string, string | null>) => {
      const changes = entry.post && older ? metadataDifferences(entry.post, older) : entry.post ? ['created'] : older ? ['removed'] : []
      if (entry.post && older && (entry.blob !== blob || entry.post.content.revision !== older.content.revision)) changes.push('content.revision')
      if (entry.post && older && ! changes.includes('content.dependencies') && ! isDeepStrictEqual(entry.dependencies, dependencies)) changes.push('content.dependencies')
      if (changes.length) commits.push({ ...entry.commit, changes, contentPath: entry.post?.content.path ?? older?.content.path })
    }
    for (const commit of history) {
      const hash = await this.blobId(commit.hash, MANIFEST_PATH)
      if (hash !== manifestBlob) {
        manifestBlob = hash
        previousPost = undefined
        if (hash) {
          const bytes = await this.readBlob(commit.hash, MANIFEST_PATH)
          const input: unknown = JSON.parse(bytes!.toString('utf8'))
          const parsed = ManifestV1.safeParse(input)
          // Stable ID history begins with manifest v1.
          if (! parsed.success) break
          previousPost = parsed.data.posts.find(post => post.id === id)
        }
      }
      const blob = previousPost ? await this.blobId(commit.hash, previousPost.content.path) : null
      const dependencies = new Map<string, string | null>()
      if (previousPost) for (const file of postDependencyPaths(previousPost)) dependencies.set(file, await this.regularBlobId(commit.hash, file))
      if (newer) record(newer, previousPost, blob, dependencies)
      if (commits.length >= limit) break
      newer = { commit, post: previousPost, blob, dependencies }
    }
    if (newer && commits.length < limit) record(newer)
    return commits
  }

  private async committedFiles(hash: string) {
    const [commit, parent] = (await this.text(['rev-list', '--parents', '-n', '1', '--end-of-options', hash, '--'])).split(' ')
    return { parent, ...await this.changedFiles(commit, parent) }
  }

  private async changedFiles(commit: string, before?: string) {
    const range = before ? [before, commit] : ['--root', commit]
    const header = ['diff-tree', '--no-commit-id', '--no-renames', '-r', ...range]
    const entries = (await this.run([...header, '--name-status', '-z', '--'])).toString('utf8').split('\0')
    const files: CommitFile[] = []
    for (let i = 0; i + 1 < entries.length && entries[i]; i += 2) {
      files.push({ path: entries[i + 1], kind: entries[i] === 'A' ? 'added' : entries[i] === 'D' ? 'removed' : 'modified' })
    }
    return { header, files }
  }

  async commitChanges(hash: string): Promise<CommitChanges> {
    const { parent, files } = await this.committedFiles(hash)
    const [before, after] = await Promise.all([this.manifestAt(parent), this.manifestAt(hash)])
    return this.describeChanges(before, after, files)
  }

  suggestPendingMessage(before: ManifestV1 | null | undefined, after: ManifestV1, files: readonly GitFileStatus[]): string | null {
    return suggestCommitMessage(this.describeChanges(before, after, files.map(file => ({
      path: this.repoPath(file.path), kind: file.worktree === 'D' ? 'removed' : ['?', 'A'].includes(file.worktree) ? 'added' : 'modified',
    }))))
  }

  async changedPostCount(head: string, base?: string): Promise<number | null> {
    const [before, after] = await Promise.all([this.manifestAt(base), this.manifestAt(head)])
    if (before === undefined || ! after) return null
    if (! base) return after.posts.length
    const { files } = await this.changedFiles(head, base)
    return this.describeChanges(before, after, files).posts.length
  }

  private async manifestAt(commit?: string): Promise<ManifestV1 | null | undefined> {
    const bytes = commit && await this.readBlob(commit, MANIFEST_PATH)
    if (! bytes) return null
    let input: unknown
    try { input = JSON.parse(bytes.toString('utf8')) }
    catch (cause) { if (cause instanceof SyntaxError) return undefined; throw cause }
    return ManifestV1.safeParse(input).data
  }

  private describeChanges(before: ManifestV1 | null | undefined, after: ManifestV1 | null | undefined, files: CommitFile[]): CommitChanges {
    const manifestPath = this.repoPath(MANIFEST_PATH)
    const manifest = files.find(file => file.path === manifestPath)
    const otherFiles = files.filter(file => file !== manifest)
    if (before === undefined || after === undefined) return { posts: [], otherFiles, manifest }
    const blog = isDeepStrictEqual(before?.blog, after?.blog) ? undefined : { before: before?.blog, after: after?.blog }
    const older = new Map(before?.posts.map(post => [post.id, post]))
    const newer = new Map(after?.posts.map(post => [post.id, post]))
    const filesByPath = new Map(otherFiles.map(file => [file.path, file]))
    const assigned = new Set<string>()
    const posts: CommitChanges['posts'] = []
    for (const id of new Set([...newer.keys(), ...older.keys()])) {
      const before = older.get(id)
      const after = newer.get(id)
      const post = (after ?? before)!
      const metadataChanged = ! isDeepStrictEqual(before, after)
      const paths = new Set([before, after].flatMap(entry => entry ? [entry.content.path, ...postDependencyPaths(entry)].map(file => this.repoPath(file)) : []))
      const changes = [...paths].flatMap(path => {
        const file = filesByPath.get(path)
        if (! file) return []
        assigned.add(path)
        return [file]
      })
      if (metadataChanged || changes.length) posts.push({ id, title: post.title, before, after, metadataChanged, files: changes })
    }
    const result: CommitChanges = { posts, otherFiles: otherFiles.filter(file => ! assigned.has(file.path)), manifest, blog }
    if (after && otherFiles.length === 1) {
      const path = this.dataPath(otherFiles[0].path)
      const favicon = localFavicon(after.blog.favicon) === path
      if (isRepositoryFile(path) || favicon || (after.posts.some(post => postDependencyPaths(post).includes(path))
        && ! after.posts.some(post => post.content.path === path))) result.singleAsset = { path, favicon }
    }
    return result
  }

  async commitPatch(hash: string, file: string): Promise<string> {
    const { header, files } = await this.committedFiles(hash)
    if (! files.some(entry => entry.path === file)) throw new GitAdapterError('git_file_missing', 'File did not change in this commit')
    return (await this.run([...header, '--no-ext-diff', '--no-textconv', '--no-color', '-p', '--', file])).toString('utf8')
  }

  async postCommits(id: string, hashes: readonly string[]): Promise<string[]> {
    const matches: string[] = []
    for (const hash of hashes) if ((await this.commitChanges(hash)).posts.some(post => post.id === id)) matches.push(hash)
    return matches
  }

  async resolveRef(ref: string): Promise<string> {
    return this.text(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])
  }

  async isAncestor(older: string, newer: string): Promise<boolean> {
    try { await git(this.root, ['merge-base', '--is-ancestor', older, newer]); return true }
    catch (cause) {
      if (exitCodeIs(cause, 1)) return false
      throw new GitAdapterError('git_failed', messageOf(cause), { cause })
    }
  }

  async findManifestRevisions(head: string, revision: string): Promise<string[]> {
    // Use local first-parent history only, and bound work for a normal deployment check.
    const commits = await this.text(['log', '--first-parent', '--max-count=50', '--format=%H', head, '--', this.repoPath(MANIFEST_PATH)])
    const matches: string[] = []
    for (const commit of commits.split('\n').filter(Boolean)) {
      const bytes = await this.readBlob(commit, MANIFEST_PATH)
      if (bytes && revisionOf(bytes) === revision) matches.push(commit)
    }
    return matches
  }

  private async blobId(commit: string, file: string, regularOnly = false): Promise<string | null> {
    const entry = await this.text(['ls-tree', '-z', commit, '--', this.repoPath(file)])
    if (! entry) return null
    const [mode, type, hash] = entry.split('\t')[0].split(' ')
    if (regularOnly && (mode !== '100644' && mode !== '100755')) return null
    if (type !== 'blob') throw new GitAdapterError('git_not_file', `Not a file in ${commit}: ${file}`)
    return hash
  }

  private async regularBlobId(commit: string, file: string): Promise<string | null> {
    return this.blobId(commit, ContentDependency.shape.path.parse(file), true)
  }

  async readBlob(commit: string, file: string, regularOnly = false): Promise<Buffer | null> {
    const hash = await this.blobId(commit, file, regularOnly)
    return hash ? this.run(['cat-file', 'blob', hash]) : null
  }

  async reader(ref: string): Promise<BlogReader> {
    const commit = await this.resolveRef(ref)
    const read = async (file: string) => {
      const bytes = await this.readBlob(commit, file)
      if (! bytes) throw new GitAdapterError('git_file_missing', `File missing in ${commit}: ${file}`)
      return bytes
    }
    const dependencyRevision = async (file: string) => {
      const hash = await this.regularBlobId(commit, file)
      return hash && revisionOf(await this.run(['cat-file', 'blob', hash]))
    }
    return {
      async readManifest() {
        const bytes = await read(MANIFEST_PATH)
        const parsed = ManifestV1.safeParse(JSON.parse(bytes.toString('utf8')))
        if (! parsed.success) throw new GitAdapterError('git_manifest_invalid', `Commit ${commit} does not contain a valid manifest v1`)
        return { manifest: parsed.data, revision: revisionOf(bytes) }
      },
      async readContent(file) {
        const bytes = await read(file)
        return { text: bytes.toString('utf8'), revision: revisionOf(bytes) }
      },
      readDependencyRevision: dependencyRevision,
    }
  }
}
