import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import type { CommitPreparation } from '@albaz/admin-core'
import type { CommitVersions, FileStaging } from '@albaz/schema'
import { GitAdapterError } from './errors'
import { git, messageOf, type GitAdapter } from './git'

export interface IndexEntry {
  mode: string
  hash: string
}

export const indexEntry = async (adapter: GitAdapter, file: string, head?: string): Promise<IndexEntry | undefined> => {
  const args = head ? ['ls-tree', head] : ['ls-files', '--stage']
  const entry = (await git(adapter.root, [...args, '-z', '--', adapter.repoPath(file)])).toString()
  if (! entry) return
  const [mode, second, third] = entry.split('\t')[0].split(' ')
  if ((! head && third !== '0') || ! ['100644', '100755'].includes(mode)) {
    throw new GitAdapterError('git_path_invalid', `Expected a regular, unconflicted file: ${file}`)
  }
  return { mode, hash: head ? third : second }
}

export interface PartialFile {
  path: string
  commit: Uint8Array
  staged?: Uint8Array
  mode: string
  stagedMode?: string
}

// Only accept explicit choices for partially staged paths in this exact review.
// Never infer that a missing choice means "replace the staged version".
export const selectVersions = (files: { path: string, staging?: FileStaging }[], versions: CommitVersions = []) => {
  const required = new Set(files.filter(file => file.staging?.state === 'partial').map(file => file.path))
  const staged = new Set<string>()
  for (const { path, version } of versions) {
    if (! required.delete(path)) throw new GitAdapterError('git_commit_plan_stale', 'Invalid or duplicate file choice')
    if (version === 'staged') staged.add(path)
  }
  if (required.size) throw new GitAdapterError('git_version_required', 'Choose the staged or working version for each partially staged file')
  return staged
}

// Like git commit --only, but the commit and the updated staging area can
// contain different versions of a single file. Never rewrite the working tree.
export const commitPartial = async (
  adapter: GitAdapter, expected: CommitPreparation, message: string, files: PartialFile[], recheck: () => Promise<void>,
  worktree: string[] = [], reviewedStaged?: ReadonlySet<string>,
) => {
  const { root } = adapter
  const index = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'index'])).toString().trimEnd())
  const lock = index + '.lock'
  const temporary = index + '.albaz-' + randomUUID()
  const run = (target: string, ...args: string[]) => git(root, args, undefined, undefined, target)
  const write = async (target: string, file: string, mode: string, bytes: Uint8Array) => {
    const hash = (await git(root, ['hash-object', '-w', '--path', adapter.repoPath(file), '--stdin'], undefined, Buffer.from(bytes))).toString().trim()
    await run(target, 'update-index', '--add', '--cacheinfo', mode, hash, adapter.repoPath(file))
  }
  await adapter.assertNoOperation()
  try { await fs.copyFile(index, lock, fs.constants.COPYFILE_EXCL) }
  catch (cause) { throw new GitAdapterError('git_index_changed', `Cannot lock Git index: ${messageOf(cause)}`, { cause }) }
  let installed = false
  try {
    // A fresh copy looks newer than the cached file stats. Keep Git's
    // same-timestamp checks active until it rewrites the temporary index.
    const { mtimeMs } = await fs.stat(index)
    const timestamp = Math.floor(mtimeMs / 1000)
    await fs.utimes(lock, timestamp, timestamp)
    await run(temporary, 'read-tree', expected.head ?? '--empty')
    const stagedPaths = worktree.filter(file => reviewedStaged?.has(file)).map(file => adapter.repoPath(file))
    if (stagedPaths.length) {
      const entries = await run(lock, 'ls-files', '--stage', '-z', '--', ...stagedPaths)
      await run(temporary, 'update-index', '--force-remove', '--', ...stagedPaths)
      await git(root, ['update-index', '-z', '--index-info'], undefined, entries, temporary)
    }
    worktree = worktree.filter(file => ! reviewedStaged?.has(file))
    if (worktree.length) {
      for (const file of worktree) await adapter.assertFilePath(file)
      const paths = worktree.map(file => adapter.repoPath(file))
      if (! reviewedStaged && (await git(root, ['diff', '--cached', '--name-only', '-z', '--', ...paths])).length) {
        throw new GitAdapterError('git_index_changed', 'Affected files were staged during the operation')
      }
      await run(temporary, 'add', '-A', '--', ...paths)
      if (reviewedStaged) {
        // Do not discard staged changes when the disk version is back at HEAD.
        const changed = (await run(temporary, 'diff', '--cached', '--no-renames', '--name-only', '-z', '--', ...paths)).toString().split('\0')
        if (paths.some(file => ! changed.includes(file))) throw new GitAdapterError('git_no_changes', 'No changes to commit for the selected version')
      }
      // Copy exactly the blobs selected for this commit, not a second read
      // of the working tree. A missing entry represents a deletion.
      const selected = await run(temporary, 'ls-files', '--stage', '-z', '--', ...paths)
      await run(lock, 'update-index', '--force-remove', '--', ...paths)
      await git(root, ['update-index', '-z', '--index-info'], undefined, selected, lock)
    }
    for (const file of files) {
      await write(temporary, file.path, file.mode, file.commit)
      await write(lock, file.path, file.stagedMode ?? file.mode, file.staged ?? file.commit)
    }
    await recheck()
    const { branch, head } = await adapter.status()
    if (! branch || branch !== expected.branch || head !== expected.head) {
      throw new GitAdapterError('git_head_changed', 'Branch or HEAD changed before committing')
    }
    await run(temporary, 'commit', '-m', message)
    await fs.rename(lock, index)
    installed = true
    return await adapter.resolveRef('HEAD')
  }
  catch (cause) {
    if (cause instanceof GitAdapterError) throw cause
    throw new GitAdapterError('git_failed', messageOf(cause), { cause })
  }
  finally {
    if (! installed) await fs.rm(lock, { force: true })
    await fs.rm(temporary, { force: true })
  }
}
