import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { IgnoreRulePreview } from '@albaz/schema'
import { git, type GitAdapter } from './git'
import { listRepositoryFiles, repositoryTarget } from './repository-files'

// Give check-ignore a private working tree containing only rule files. Using the
// original Git directory keeps info/exclude, global rules and repo config in scope.
export const previewIgnoreRules = async (adapter: GitAdapter, file: string, text: string): Promise<IgnoreRulePreview> => {
  await repositoryTarget(adapter, file)
  const candidates: string[] = []
  const { paths } = await listRepositoryFiles(adapter, candidates)
  const subtree = path.posix.dirname(file)
  const files = candidates.filter(name => subtree === '.' || name.startsWith(subtree + '/'))
  const tracked = new Set((await git(adapter.dataRoot, ['ls-files', '--cached', '-z', '--', '.'])).toString('utf8').split('\0'))
  const rules = paths.map(name => adapter.repoPath(name))
  for (let dir = adapter.dataRoot; dir !== adapter.root; dir = path.dirname(dir)) {
    rules.push(path.relative(adapter.root, path.join(dir, '..', '.gitignore')))
  }
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-ignore-'))
  try {
    for (const rule of rules) {
      const source = path.join(adapter.root, rule)
      const target = path.join(temp, rule)
      const stat = await fs.lstat(source).catch(cause => { if (cause.code !== 'ENOENT') throw cause })
      if (! stat?.isFile()) continue
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(source, target)
    }
    const target = path.join(temp, adapter.repoPath(file))
    await fs.mkdir(path.dirname(target), { recursive: true })
    const before = await adapter.pathsMatchingIgnoreRules(files, temp)
    await fs.writeFile(target, text)
    const after = await adapter.pathsMatchingIgnoreRules(files, temp)
    return {
      ignored: files.filter(name => ! tracked.has(name) && ! before.has(name) && after.has(name)),
      included: files.filter(name => ! tracked.has(name) && before.has(name) && ! after.has(name)),
      tracked: files.filter(name => tracked.has(name) && after.has(name)),
    }
  }
  finally { await fs.rm(temp, { recursive: true, force: true }) }
}
