import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import type { CommitPreparation } from '@albaz/admin-core'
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

// Like git commit --only, but the commit and the updated staging area can
// contain different versions of a single file. Never rewrite the working tree.
export const commitPartial = async (
  adapter: GitAdapter, expected: CommitPreparation, message: string, files: PartialFile[], recheck: () => Promise<void>,
  worktree: string[] = [],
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
  if (! expected.head) throw new GitAdapterError('git_manifest_invalid', 'Commit the initial manifest first')
  await adapter.assertNoOperation()
  try { await fs.copyFile(index, lock, fs.constants.COPYFILE_EXCL) }
  catch (cause) { throw new GitAdapterError('git_index_changed', `Cannot lock Git index: ${messageOf(cause)}`, { cause }) }
  let installed = false
  try {
    await run(temporary, 'read-tree', expected.head)
    if (worktree.length) {
      for (const file of worktree) await adapter.assertFilePath(file)
      const paths = worktree.map(file => adapter.repoPath(file))
      if ((await git(root, ['diff', '--cached', '--name-only', '-z', expected.head, '--', ...paths])).length) {
        throw new GitAdapterError('git_index_changed', 'Affected files were staged during the operation')
      }
      await run(temporary, 'add', '-A', '--', ...paths)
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
