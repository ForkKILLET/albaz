import fs from 'node:fs/promises'
import path from 'node:path'
import type Connect from 'connect'
import type { Plugin } from 'vite'
import { compileTypst, openFileSystemRepository } from '@albaz/admin-core'
import { ManifestRelativePath, TYPST_ARTIFACT_DIR, typstArtifactPath } from '@albaz/schema'

const artifact = (html: string, revision: string) => JSON.stringify({ html, revision })

export const compileTypstArtifacts = async (dataDir?: string) => {
  const outputs = new Map<string, string>()
  if (! dataDir) return outputs
  const repository = await openFileSystemRepository({ dataDir })
  const { manifest } = await repository.readManifest()
  for (const post of manifest.posts) {
    if (post.content.mediaType !== 'text/typst') continue
    const file = post.content.path
    const { revision } = await repository.readContent(file)
    outputs.set(typstArtifactPath(file), artifact(await compileTypst(repository.dataRoot, file), revision))
  }
  return outputs
}

export const typstBuildAssets = (dataDir?: string): Plugin => ({
  name: 'albaz:typst-assets',
  async generateBundle() {
    for (const [fileName, source] of await compileTypstArtifacts(dataDir)) this.emitFile({ type: 'asset', fileName, source })
  },
})

export const writeTypstArtifacts = async (dist: string, outputs: ReadonlyMap<string, string>) => {
  for (const [file, body] of outputs) {
    const target = path.join(dist, file)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, body)
  }
}

export const serveTypst: (dataDir: string) => Connect.NextHandleFunction = dataDir => async (request, response, next) => {
  if (request.method !== 'GET') return next()
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  const prefix = `/${TYPST_ARTIFACT_DIR}/`
  if (! pathname.startsWith(prefix) || ! pathname.endsWith('.json')) return next()
  try {
    const relative = ManifestRelativePath.safeParse(decodeURIComponent(pathname.slice(prefix.length, -5)))
    if (! relative.success) { response.writeHead(400).end(); return }
    const repository = await openFileSystemRepository({ dataDir })
    const { manifest } = await repository.readManifest()
    if (! manifest.posts.some(post => post.content.mediaType === 'text/typst' && post.content.path === relative.data)) {
      response.writeHead(404).end()
      return
    }
    const { revision } = await repository.readContent(relative.data)
    const html = await compileTypst(repository.dataRoot, relative.data)
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(artifact(html, revision))
  }
  catch (cause) {
    response.writeHead(422, { 'Content-Type': 'text/plain; charset=utf-8' }).end(cause instanceof Error ? cause.message : String(cause))
  }
}
