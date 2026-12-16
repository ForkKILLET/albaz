import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { ContentDependency, ManifestRelativePath, TypstPackage } from '@albaz/schema'
import { resolveDataPathForWrite, resolveExistingDataPath } from './adapters/filesystem/paths'

const execute = promisify(execFile)

export class TypstCompileError extends Error {
  readonly code: 'typst_unavailable' | 'typst_compile_failed'

  constructor(code: TypstCompileError['code'], message: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}

export function compileTypst(root: string, contentPath: string, signal?: AbortSignal): Promise<string> {
  return runTypst(root, contentPath, ['--features', 'html', '--format', 'html'], '-', signal)
}

async function runTypst(root: string, contentPath: string, extra: string[], output: string, signal?: AbortSignal): Promise<string> {
  const entry = await resolveExistingDataPath(root, ManifestRelativePath.parse(contentPath))
  try {
    const { stdout } = await execute('typst', ['compile', '--root', root, ...extra, entry, output], {
      cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024, signal,
    })
    return stdout
  }
  catch (cause) {
    if (signal?.aborted) throw cause
    if (typeof cause === 'object' && cause && 'code' in cause && cause.code === 'ENOENT') {
      throw new TypstCompileError('typst_unavailable', 'Install Typst 0.15 or later and make `typst` available on PATH.', { cause })
    }
    const diagnostics = typeof cause === 'object' && cause && 'stderr' in cause && typeof cause.stderr === 'string' ? cause.stderr.trim() : ''
    throw new TypstCompileError('typst_compile_failed', `Cannot render ${contentPath} with Typst.\n${diagnostics || (cause instanceof Error ? cause.message : String(cause))}`, { cause })
  }
}

export function compileTypstDraft(root: string, contentPath: string, text: string, signal?: AbortSignal): Promise<string> {
  return withTypstDraft(root, contentPath, text, (workspace, relative) => compileTypst(workspace, relative, signal))
}

export function previewTypstDraft(root: string, contentPath: string, text: string, signal?: AbortSignal) {
  return compileWithDependencies(root, contentPath, text, 'html', signal)
}

export async function scanTypstDependencies(root: string, contentPath: string, text: string, signal?: AbortSignal) {
  const { dependencies, packages } = await compileWithDependencies(root, contentPath, text, 'pdf', signal)
  return { paths: dependencies, packages }
}

function compileWithDependencies(root: string, contentPath: string, text: string, format: 'html' | 'pdf', signal?: AbortSignal) {
  return withTypstDraft(root, contentPath, text, async (workspace, relative) => {
    const sidecar = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-typst-output-'))
    try {
      const output = path.join(sidecar, `entry.${format}`)
      const result = await runTypst(workspace, relative,
        [...(format === 'html' ? ['--features', 'html'] : []), '--format', format, '--deps', '-', '--deps-format', 'json'], output, signal)
      const { inputs } = JSON.parse(result) as { inputs: string[] }
      const paths = new Set<string>()
      const packages = new Set<string>()
      for (const input of inputs) {
        const file = path.relative(workspace, path.resolve(workspace, input)).split(path.sep).join('/')
        // Typst lists a package manifest for every resolved import, including transitive ones.
        if (file.startsWith('../') || path.isAbsolute(file)) {
          const match = /(?:^|\/)preview\/([^/]+)\/([^/]+)\/typst\.toml$/.exec(file)
          if (match) {
            const spec = TypstPackage.safeParse(`@preview/${match[1]}:${match[2]}`)
            if (spec.success) packages.add(spec.data)
          }
          continue
        }
        if (file === relative || ! ContentDependency.shape.path.safeParse(file).success) continue
        await resolveExistingDataPath(root, file)
        paths.add(file)
      }
      return { dependencies: [...paths].sort(), packages: [...packages].sort(), html: format === 'html' ? await fs.readFile(output, 'utf8') : undefined }
    }
    finally { await fs.rm(sidecar, { recursive: true, force: true }) }
  })
}

async function withTypstDraft<T>(root: string, contentPath: string, text: string,
  run: (workspace: string, relative: string) => Promise<T>,
): Promise<T> {
  const relative = ManifestRelativePath.parse(contentPath)
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-typst-'))
  try {
    // Mirror the draft's ancestors; the original project and its files remain read-only.
    const workspace = await fs.realpath(temporary)
    const segments = relative.split('/')
    const draft = path.join(workspace, ...segments)
    let source = root
    let target = workspace
    for (const segment of segments) {
      const entries = await fs.readdir(source, { withFileTypes: true }).catch((cause: NodeJS.ErrnoException) => {
        if (cause.code === 'ENOENT') return []
        throw cause
      })
      for (const entry of entries) {
        if (entry.name === segment || entry.name.startsWith('.') || entry.name === '@albaz') continue
        const from = path.join(source, entry.name)
        const to = path.join(target, entry.name)
        if (entry.isDirectory()) await fs.symlink(from, to, 'junction')
        else if (entry.isFile()) await fs.symlink(from, to, 'file')
      }
      source = path.join(source, segment)
      target = path.join(target, segment)
      if (target !== draft) {
        // Follow a draft ancestor only if it still belongs to the data root.
        source = await resolveDataPathForWrite(root, path.relative(root, source).split(path.sep).join('/'))
        await fs.mkdir(target)
      }
    }
    await fs.writeFile(draft, text, { flag: 'wx' })
    return await run(workspace, relative)
  }
  finally { await fs.rm(temporary, { recursive: true, force: true }) }
}
