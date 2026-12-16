import type { IncomingMessage } from 'node:http'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import {
  compareBlogs, compareDependencies, comparePost, previewTypstDraft, TypstCompileError, createAdminService, createPublicationCheck, HttpBlogReader, revisionOf,
  draftWorkspaceId, openDraftStore, openFileSystemRepository, postDependencyPaths, preparePublication, scanMarkdownDependencies, scanTypstDependencies, waitForPublication, PostNotFoundError,
} from '@albaz/admin-core'
import type { AdminService, ResolveDeploymentEndpoint } from '@albaz/admin-core'
import {
  addDeploymentDirections, assetMessage, blogDataCommitMessage, GitAdapter, GitAdapterError, GitCommitError, GitPublishAdapter,
  localFavicon, planCommitReword, postUpdateCommitMessage, prepareBlogCommit, preparePostCommit, rewordCommit, selectVersions, withGitCommit,
} from '@albaz/admin-git'
import type { GitCommitMessage, GitPublishOptions } from '@albaz/admin-git'
import {
  AdminCommit, AdminCreatePost, AdminImportPost, AdminMoveContent, AdminPlanMove, AdminPublish, AdminRemovePost, AdminReword, AdminUpdateProject,
  AdminScanDependencies, AdminSyncContent, AdminTypstPreview, AdminUpdateBlog, AdminUpdatePost, CommitScope, DraftKey, DraftWrite, MANIFEST_PATH, ManifestRelativePath, ManifestV1,
} from '@albaz/schema'
import type { AdminCapabilities, AdminProjectSettings } from '@albaz/schema'

import { version as serverVersion } from '../package.json'
import { openTextDraftStore } from '@albaz/admin-core'
import { decodeRepositoryText, isRepositoryFile, listRepositoryFiles, previewIgnoreRules, readRepositoryFile, saveRepositoryFile } from '@albaz/admin-git'
import { PreviewIgnoreRules, TextDraftWrite, WriteRepositoryFile } from '@albaz/schema'
import { HttpError } from './errors'
import { decodeId, readJson, readLimit } from './request'

export interface AdminApiOptions {
  dataDir: string
  cliVersion?: string
  draftDirectory?: string
  autoCommit?: boolean
  commitMessage?: string
  resolveDeployment?: ResolveDeploymentEndpoint
  deploymentUrl?: string
  publication?: GitPublishOptions
  projectEditor?: { read(): Promise<AdminProjectSettings>, write(command: AdminUpdateProject): Promise<void> }
  discoverDeployment?: (site: string, signal: AbortSignal) => Promise<string>
}

export const createAdminApi = (admin: AdminService, options: AdminApiOptions) => {
  const workspaceId = draftWorkspaceId(options.dataDir)
  const drafts = () => openDraftStore(options.dataDir, options.draftDirectory)
  const fileDrafts = () => openTextDraftStore(options.dataDir, options.draftDirectory)
  const managedPath = (url: URL) => {
    const file = url.searchParams.get('path')
    if (! file || ! isRepositoryFile(file)) throw new HttpError(400, 'invalid_request', 'Expected a managed repository file')
    return file
  }
  const keyFrom = (url: URL) => {
    const result = DraftKey.safeParse(Object.fromEntries(url.searchParams))
    if (! result.success) throw new HttpError(400, 'invalid_request', 'Invalid draft key')
    return result.data
  }
  const openGit = () => GitAdapter.open(options.dataDir)
  const optionalGit = () => openGit().catch(cause => {
    if (cause instanceof GitAdapterError && cause.code === 'git_repository_unavailable') return undefined
    throw cause
  })
  const commitHash = (value: string | null) => {
    if (! value || ! /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)) throw new HttpError(400, 'invalid_revision', 'Expected a full Git commit hash')
    return value
  }
  const historyPage = async (url: URL, postId?: string, file?: string) => {
    const limit = readLimit(url)
    const git = await openGit()
    const cursor = url.searchParams.get('cursor')
    const start = cursor === null ? undefined : commitHash(cursor)
    if (start) {
      const { head } = await git.status()
      if (! head || ! await git.isAncestor(start, head)) {
        throw new HttpError(409, 'git_history_changed', 'The Git history changed. Refresh it before continuing.')
      }
    }
    const commits = postId === undefined ? await git.log(limit + 1, start, file) : await git.postLog(postId, limit + 1, start)
    return { commits: commits.slice(0, limit), nextCursor: commits[limit]?.hash ?? null }
  }
  const autoCommit = (settings?: AdminProjectSettings) => options.autoCommit ?? settings?.config.git?.autoCommit ?? false
  const shouldCommit = async (request: { commit?: boolean, message?: string }) =>
    request.commit ?? (request.message !== undefined || autoCommit(await options.projectEditor?.read()))
  const mutation = async (request: { commit?: boolean, message?: string }, message: GitCommitMessage, sync = false) => {
    if (! await shouldCommit(request)) return admin
    return createAdminService({
      repository: withGitCommit(admin.repository, await openGit(), request.message ?? options.commitMessage ?? message, sync),
    })
  }
  const deployment = async () => {
    const settings = await options.projectEditor?.read()
    const configured = settings?.config.deployment
    const site = configured?.site
    const endpoint = settings?.config.data.endpoint
    const httpEndpoint = endpoint && /^https?:\/\//i.test(endpoint) ? endpoint : undefined
    const discover = options.discoverDeployment
    const publish = settings ? (configured && 'using' in configured ? configured : undefined) : options.publication
    return {
      settings,
      url: site ?? httpEndpoint ?? options.deploymentUrl,
      resolve: site && discover
        ? (signal?: AbortSignal) => discover(site, signal ?? AbortSignal.timeout(15_000))
        : httpEndpoint ? () => httpEndpoint : options.resolveDeployment,
      publish,
      revision: settings && createHash('sha256').update(JSON.stringify([settings.revision, configured])).digest('hex'),
    }
  }
  const remoteReader = async (resolve: ResolveDeploymentEndpoint | undefined) => {
    const signal = AbortSignal.timeout(15_000)
    let endpoint: string | undefined
    try { endpoint = await resolve?.(signal) }
    catch (cause) {
      throw new HttpError(502, 'deployment_unavailable', cause instanceof Error ? cause.message : String(cause))
    }
    if (! endpoint) throw new HttpError(409, 'deployment_not_configured', 'No deployed data endpoint configured')
    return new HttpBlogReader(endpoint, fetch, signal)
  }
  const capabilities = async (): Promise<AdminCapabilities> => {
    const git = !! await optionalGit()
    const current = await deployment()
    return { workspaceId, serverVersion, cliVersion: options.cliVersion,
      autoCommit: autoCommit(current.settings), git, deployment: !! current.resolve, deploymentUrl: current.url, publish: git && !! current.publish,
      typstFonts: current.settings?.config.typst?.fonts,
      typstPackageEndpoint: current.settings?.config.typst?.packages?.endpoint,
      ...(options.projectEditor ? { projectSettings: true } : {}) }
  }
  const projectSettings = async (): Promise<AdminProjectSettings> => {
    const { settings } = await deployment()
    if (! settings) throw new HttpError(404, 'not_found', 'Project configuration is unavailable')
    const target = await openGit().then(git => new GitPublishAdapter(git).publicationTarget()).catch(cause => {
      if (cause instanceof GitAdapterError) return undefined
      throw cause
    })
    return { ...settings, target }
  }
  const publication = async (current: Awaited<ReturnType<typeof deployment>>) => {
    if (! current.publish) throw new HttpError(409, 'publish_not_configured', 'Configure deployment.using: git before publishing')
    const adapter = new GitPublishAdapter(await openGit(), current.publish)
    const { plan, warnings } = await preparePublication(admin, adapter)
    const { reader, ...preview } = plan
    const check = createPublicationCheck(reader, current.resolve ?? (() => undefined))
    return { adapter, plan, preview: { ...preview, settingsRevision: current.revision }, warnings, check }
  }
  const commitScope = (url: URL): CommitScope => {
    const params = Object.fromEntries(url.searchParams)
    const parsed = CommitScope.safeParse(params.type ? params : params.post !== undefined && Object.keys(params).length === 1
      ? { type: 'post', id: params.post } : { type: 'all', ...params })
    if (! parsed.success) throw new HttpError(400, 'invalid_request', 'Invalid commit scope')
    return parsed.data
  }
  const pendingCommit = async (adapter: GitAdapter, postId?: string) => {
    const status = await adapter.status()
    const snapshot = await admin.getSnapshot()
    const { manifest, revision } = snapshot
    const paths = new Set<string>()
    const assets = new Set<string>()
    const shared = new Set<string>()
    // Include old paths when a post was removed or its content moved.
    const previous = status.head && await adapter.readBlob(status.head, MANIFEST_PATH)
    let before: ManifestV1 | undefined
    if (previous) {
      let input: unknown
      try { input = JSON.parse(previous.toString('utf8')) }
      catch (cause) { if (! (cause instanceof SyntaxError)) throw cause }
      const parsed = ManifestV1.safeParse(input)
      if (parsed.success) before = parsed.data
    }
    let partial: Awaited<ReturnType<typeof preparePostCommit>> | undefined
    let blockedIndex = false
    const filesFor = (post: ManifestV1['posts'][number]) => [post.content.path, ...postDependencyPaths(post)]
    let defaultMessage = blogDataCommitMessage
    if (postId !== undefined) {
      const post = manifest.posts.find(item => item.id === postId)
      if (! post) throw new PostNotFoundError(postId)
      const previousPost = before?.posts.find(item => item.id === postId)
      const otherFiles = new Set([...manifest.posts, ...(before?.posts ?? [])].filter(item => item.id !== postId).flatMap(filesFor))
      const icon = localFavicon(manifest.blog.favicon)
      if (icon) otherFiles.add(icon)
      const bodies = new Set([...manifest.posts, ...(before?.posts ?? [])].map(item => item.content.path))
      for (const file of postDependencyPaths(post)) {
        if (bodies.has(file)) continue
        assets.add(file)
        if (otherFiles.has(file)) shared.add(file)
      }
      paths.add(post.content.path)
      for (const file of [...postDependencyPaths(post), ...(previousPost ? filesFor(previousPost) : [])]) {
        if (! otherFiles.has(file)) paths.add(file)
      }
      if (! isDeepStrictEqual(previousPost, post)) {
        paths.add(MANIFEST_PATH)
        if (before && status.head) {
          try { partial = await preparePostCommit(adapter, status.head, manifest, postId, true) }
          catch (cause) {
            if (! (cause instanceof GitAdapterError)) throw cause
            blockedIndex = true
          }
        }
        else blockedIndex = !! previous || manifest.posts.length > 1
      }
      defaultMessage = before && previousPost ? postUpdateCommitMessage({ id: postId })(before, manifest) : `albaz: create ${post.route.path}`
    }
    else {
      paths.add(MANIFEST_PATH)
      const icon = localFavicon(manifest.blog.favicon)
      if (icon) paths.add(icon)
      for (const post of [...manifest.posts, ...(before?.posts ?? [])]) for (const file of filesFor(post)) paths.add(file)
    }
    const plan = await adapter.pendingCommit(status, new Set([...paths, ...shared]), options.commitMessage ?? defaultMessage, postId === undefined ? 'workspace' : 'post')
    if (postId !== undefined) {
      plan.assets = plan.files.flatMap(file => assets.has(file.path) && file.revision
        ? [{ path: file.path, revision: file.revision, shared: shared.has(file.path), staging: file.staging }] : [])
      plan.excluded.push(...plan.files.filter(file => shared.has(file.path)))
      plan.files = plan.files.filter(file => ! shared.has(file.path))
    }
    if (options.commitMessage === undefined && (postId === undefined || (plan.files.length === 1 && plan.assets?.some(asset => asset.path === plan.files[0].path)))) {
      plan.message = adapter.suggestPendingMessage(previous ? before : null, manifest, plan.files) ?? defaultMessage
    }
    const index = plan.files.find(file => file.path === MANIFEST_PATH)
    if ((await admin.getSnapshot()).revision !== revision) throw new HttpError(409, 'git_commit_plan_stale', 'The blog index changed while preparing the commit')
    if (partial) {
      if (! index) throw new HttpError(409, 'git_commit_plan_stale', 'Index change is unavailable')
      index.staging = partial.staging && { ...partial.staging, revision: index.staging?.revision }
      plan.revision = revisionOf(JSON.stringify([postId, plan.revision, revision, partial.staged]))
    }
    if (index && blockedIndex) index.blocked ??= 'shared-index'
    if (postId === undefined && (! previous || before) && index && ! index.blocked) {
      plan.manifestDiff = { before, after: manifest }
    }
    return { status, plan, partial, snapshot }
  }

  return async (request: IncomingMessage, url: URL): Promise<unknown> => {
    const method = request.method
    const route = url.pathname
    switch (`${method} ${route}`) {
      case 'GET /api/v1/capabilities': return capabilities()
      case 'GET /api/v1/drafts': return (await drafts()).keys()
      case 'GET /api/v1/draft': return (await drafts()).read(keyFrom(url))
      case 'PUT /api/v1/draft': return (await drafts()).write(keyFrom(url), await readJson(request, DraftWrite))
      case 'GET /api/v1/snapshot': return admin.getSnapshot()
      case 'GET /api/v1/validate': return admin.validate()
      case 'GET /api/v1/status': return admin.getContentStatus()
      case 'GET /api/v1/imports': {
        const file = url.searchParams.get('path')
        if (file === null) {
          const files = await admin.listImportableFiles()
          const adapter = files.length ? await optionalGit() : undefined
          if (! adapter) return files
          const ignored = await adapter.pathsMatchingIgnoreRules(files.map(file => file.path))
          return url.searchParams.get('includeIgnored') === 'true'
            ? files.map(file => ignored.has(file.path) ? { ...file, gitIgnored: true } : file)
            : files.filter(file => ! ignored.has(file.path))
        }
        const parsed = ManifestRelativePath.safeParse(file)
        if (! parsed.success) throw new HttpError(400, 'invalid_request', 'Expected a path relative to the data directory')
        return admin.previewImport(parsed.data)
      }
      case 'POST /api/v1/imports': {
        const { commit, message, ...command } = await readJson(request, AdminImportPost)
        return (await mutation({ commit, message }, `albaz: import ${command.routePath}`, true)).importPost(command)
      }
      case 'POST /api/v1/preview/typst': {
        const { path, text } = await readJson(request, AdminTypstPreview)
        const controller = new AbortController()
        const cancel = () => controller.abort()
        request.socket.once('close', cancel)
        try { return await previewTypstDraft(options.dataDir, path, text, controller.signal) }
        catch (cause) {
          if (cause instanceof TypstCompileError) throw new HttpError(422, cause.code, cause.message)
          throw cause
        }
        finally { request.socket.off('close', cancel) }
      }
      case 'POST /api/v1/dependencies/scan': {
        const { path, text, mediaType } = await readJson(request, AdminScanDependencies)
        if (mediaType === 'text/markdown') return { paths: scanMarkdownDependencies(text, path) }
        if (mediaType !== 'text/typst') throw new HttpError(422, 'unsupported_dependency_scan', 'This content format only supports manual dependencies')
        const controller = new AbortController()
        const cancel = () => controller.abort()
        request.socket.once('close', cancel)
        try { return { paths: await scanTypstDependencies(options.dataDir, path, text, controller.signal) } }
        catch (cause) {
          if (cause instanceof TypstCompileError) throw new HttpError(422, cause.code, cause.message)
          throw cause
        }
        finally { request.socket.off('close', cancel) }
      }
      case 'PATCH /api/v1/blog': {
        const { commit, message, expectedCommitRevision, versions, ...command } = await readJson(request, AdminUpdateBlog)
        if (! await shouldCommit({ commit, message })) return admin.updateBlog(command)
        const adapter = await openGit()
        const current = await admin.getSnapshot()
        const favicon = command.favicon === undefined ? current.manifest.blog.favicon : command.favicon ?? ''
        const prepared = await prepareBlogCommit(adapter, current, favicon)
        if (! prepared.plan.branch) throw new HttpError(409, 'git_detached_head', 'Check out a branch before committing')
        if (expectedCommitRevision && expectedCommitRevision !== prepared.plan.revision) {
          throw new HttpError(409, 'git_commit_plan_stale', 'The branch, settings or favicon changed')
        }
        const editing = command.title !== undefined || command.favicon !== undefined || command.footer !== undefined
        prepared.choices(versions, false, editing)
        const result = await admin.updateBlog(command)
        try {
          const saved = await admin.getSnapshot()
          if (saved.revision !== result.manifestRevision) throw new HttpError(409, 'git_commit_plan_stale', 'The index changed after saving')
          const gitCommit = await prepared.commit(saved, message ?? options.commitMessage, versions)
          return { ...result, gitCommit }
        }
        catch (cause) {
          if (! result.changes.length) throw cause
          const icon = localFavicon(favicon)
          throw new GitCommitError(result, [MANIFEST_PATH, ...(icon && prepared.plan.faviconChanged ? [icon] : [])], cause)
        }
      }
      case 'POST /api/v1/posts': {
        const { commit, message, ...command } = await readJson(request, AdminCreatePost)
        return (await mutation({ commit, message }, `albaz: create ${command.routePath}`)).createPost(command)
      }
      case 'POST /api/v1/sync': {
        const { commit, message, ...command } = await readJson(request, AdminSyncContent)
        return (await mutation({ commit, message }, 'albaz: synchronize content', true)).syncContent(command)
      }
      case 'GET /api/v1/git/status': return (await openGit()).status()
      case 'GET /api/v1/git/files': return { ...await listRepositoryFiles(await openGit()), drafts: await (await fileDrafts()).keys() }
      case 'GET /api/v1/git/file': return readRepositoryFile(await openGit(), managedPath(url))
      case 'POST /api/v1/git/file/preview': return previewIgnoreRules(await openGit(), managedPath(url), (await readJson(request, PreviewIgnoreRules)).text)
      case 'PUT /api/v1/git/file': return saveRepositoryFile(await openGit(), managedPath(url), await readJson(request, WriteRepositoryFile))
      case 'GET /api/v1/git/file/draft': return (await fileDrafts()).read(managedPath(url))
      case 'PUT /api/v1/git/file/draft': return (await fileDrafts()).write(managedPath(url), await readJson(request, TextDraftWrite))
      case 'GET /api/v1/git/workspace/patch': {
        const file = url.searchParams.get('file')
        if (! file) throw new HttpError(400, 'invalid_request', 'Expected a changed data file')
        return { patch: await (await openGit()).workspacePatch(file) }
      }
      case 'GET /api/v1/publish/pending-count': {
        const { publish } = await deployment()
        if (! publish) return { count: null }
        const adapter = new GitPublishAdapter(await openGit(), publish)
        return { count: await adapter.pendingPostCount(AbortSignal.timeout(10_000)) }
      }
      case 'GET /api/v1/git/remote-head': {
        const current = await deployment()
        const adapter = new GitPublishAdapter(await openGit(), current.publish)
        try { return await adapter.remoteHead(current.publish ? 'publication' : 'upstream', AbortSignal.timeout(10_000)) }
        catch (cause) {
          if (cause instanceof GitAdapterError && cause.code === 'git_publish_failed') {
            throw new HttpError(502, 'git_remote_unavailable', 'Cannot query the Git remote branch')
          }
          throw cause
        }
      }
      case 'GET /api/v1/git/log': return historyPage(url)
      case 'GET /api/v1/git/file/log': return historyPage(url, undefined, managedPath(url))
      case 'GET /api/v1/git/file/version':
      case 'GET /api/v1/git/commit/changes': {
        const hash = commitHash(url.searchParams.get('hash'))
        const git = await openGit()
        const head = (await git.status()).head
        if (! head || ! await git.isAncestor(hash, head)) throw new HttpError(404, 'not_found', 'Commit is not in branch history')
        if (url.pathname.endsWith('/file/version')) {
          const path = managedPath(url)
          const blob = await git.readBlob(hash, path, true)
          return { text: blob ? decodeRepositoryText(blob) : null, patch: await git.commitPatch(hash, git.repoPath(path)) }
        }
        const file = url.searchParams.get('file')
        return file === null ? git.commitChanges(hash) : { patch: await git.commitPatch(hash, file) }
      }
      case 'GET /api/v1/git/commit/reword': return planCommitReword(await openGit(), commitHash(url.searchParams.get('hash')))
      case 'POST /api/v1/git/commit/reword': {
        const hash = commitHash(url.searchParams.get('hash'))
        return rewordCommit(await openGit(), hash, await readJson(request, AdminReword))
      }
      case 'GET /api/v1/git/commit/plan': {
        const scope = commitScope(url)
        const adapter = await openGit()
        if (scope.type === 'blog') return (await prepareBlogCommit(adapter, await admin.getSnapshot(), scope.favicon)).plan
        if (scope.type === 'asset' || scope.type === 'repository' || scope.type === 'workspace-file') throw new HttpError(400, 'invalid_request', 'Review the file in its parent plan')
        return (await pendingCommit(adapter, scope.type === 'post' ? scope.id : undefined)).plan
      }
      case 'POST /api/v1/git/commit': {
        const { expectedRevision, message, versions } = await readJson(request, AdminCommit)
        const adapter = await openGit()
        const scope = commitScope(url)
        const stale = () => new HttpError(409, 'git_commit_plan_stale', 'Changes differ from the reviewed version')
        if (scope.type === 'blog' || (scope.type === 'asset' && ! scope.post)) {
          const snapshot = await admin.getSnapshot()
          const prepared = await prepareBlogCommit(adapter, snapshot, scope.type === 'asset' ? scope.path : undefined)
          if (expectedRevision !== prepared.plan.revision) throw stale()
          if (! prepared.plan.branch) throw new HttpError(409, 'git_detached_head', 'Check out a branch before committing')
          if (scope.type === 'blog') return prepared.commit(snapshot, message ?? options.commitMessage, versions)
          if (! prepared.plan.faviconChanged) throw stale()
          return prepared.commitFavicon(message ?? options.commitMessage, versions)
        }
        if (scope.type === 'repository') {
          return adapter.commitRepositoryFile(scope.path, expectedRevision, message ?? options.commitMessage, versions)
        }
        if (scope.type === 'asset') {
          const review = async () => {
            const { plan, status, snapshot } = await pendingCommit(adapter, scope.post)
            const asset = plan.assets?.find(file => file.path === scope.path)
            if (! plan.branch || asset?.revision !== expectedRevision) throw stale()
            return { status, asset, favicon: localFavicon(snapshot.manifest.blog.favicon) === scope.path }
          }
          const { status, asset, favicon } = await review()
          const summary = message ?? options.commitMessage ?? assetMessage(scope.path, favicon)
          const file = status.files.find(item => item.path === scope.path)!
          return adapter.commitReviewed([{ ...file, staging: asset.staging }], summary, status, async () => { await review() }, versions)
        }
        const postId = scope.type === 'post' ? scope.id : undefined
        const reviewed = async () => {
          const current = await pendingCommit(adapter, postId)
          if (current.plan.revision !== expectedRevision) throw stale()
          return current
        }
        const { plan, status, partial, snapshot } = await reviewed()
        if (scope.type === 'workspace-file') {
          const file = plan.files.find(item => item.path === scope.path)
          if (! plan.branch || ! file || file.blocked || file.staging?.state !== 'partial') throw stale()
          const summary = message ?? options.commitMessage ?? assetMessage(file.path, localFavicon(snapshot.manifest.blog.favicon) === file.path)
          return adapter.commitReviewed([file], summary, status, async () => { await reviewed() }, versions)
        }
        if (! plan.files.length) throw new HttpError(409, 'git_no_changes', 'There are no pending blog changes')
        if (! plan.branch || plan.files.some(file => file.blocked)) throw new HttpError(409, 'git_pending_blocked', 'Check out a branch and resolve blocked blog files before committing')
        const files = plan.files.map(file => file.path)
        const recheck = async () => { await reviewed() }
        return partial
          ? partial.commit(snapshot, plan.branch, files, message ?? plan.message, recheck, selectVersions(plan.files, versions))
          : adapter.commitReviewed(plan.files, message ?? plan.message, status, recheck, versions)
      }
      case 'GET /api/v1/deployment': {
        const current = await deployment()
        const report = await compareBlogs(admin.repository, await remoteReader(current.resolve), { verify: url.searchParams.get('verify') === 'true' })
        if (report.posts.some(entry => entry.deployment.state === 'changed')) {
          try { return await addDeploymentDirections(report, await openGit(), current.publish) }
          catch { /* The HTTP comparison remains useful when Git history cannot establish direction. */ }
        }
        return report
      }
      case 'GET /api/v1/settings': return projectSettings()
      case 'PATCH /api/v1/settings': {
        if (! options.projectEditor) throw new HttpError(404, 'not_found', 'Project configuration is unavailable')
        await options.projectEditor.write(await readJson(request, AdminUpdateProject))
        return projectSettings()
      }
      case 'GET /api/v1/publish/deployment': {
        const current = await deployment()
        if (! current.publish) throw new HttpError(409, 'publish_not_configured', 'Configure deployment.using: git before publishing')
        const revision = commitHash(url.searchParams.get('revision'))
        const reader = await (await openGit()).reader(revision)
        const check = createPublicationCheck(reader, current.resolve ?? (() => undefined))
        return current.resolve && url.searchParams.get('wait') === 'true'
          ? waitForPublication(check, 60_000)
          : check(AbortSignal.timeout(15_000))
      }
      case 'POST /api/v1/publish/plan': {
        const { adapter, preview, warnings, check } = await publication(await deployment())
        const post = url.searchParams.get('post')
        const focusedCommits = post === null ? undefined : await adapter.repository.postCommits(post, preview.commits.map(commit => commit.hash))
        return { plan: preview, warnings, focusedCommits, deployment: await check(AbortSignal.timeout(15_000)) }
      }
      case 'POST /api/v1/publish': {
        const command = await readJson(request, AdminPublish)
        const { expected } = command
        const current = await deployment()
        if (expected.settingsRevision !== current.revision) throw new HttpError(409, 'git_publish_plan_stale', 'Publication settings changed; prepare a new plan')
        const { adapter, plan, preview, warnings } = await publication(current)
        if (expected.target !== plan.target || expected.revision !== plan.revision || expected.remoteRevision !== plan.remoteRevision || expected.sourceBranch !== plan.sourceBranch) {
          throw new HttpError(409, 'git_publish_plan_stale', 'Publication changed; prepare a new plan')
        }
        if ((await deployment()).revision !== current.revision) throw new HttpError(409, 'git_publish_plan_stale', 'Publication settings changed; prepare a new plan')
        const result = await adapter.publish(plan)
        return { ...result, plan: preview, warnings }
      }
    }

    const match = /^\/api\/v1\/posts\/([^/]+)(?:\/(log|diff|dependencies\/deployment|move|move\/plan))?$/.exec(route)
    if (match) {
      const id = decodeId(match[1])
      switch (`${method} ${match[2] ?? ''}`) {
        case 'GET ': return admin.getPost(id)
        case 'PATCH ': {
          const { commit, message, ...command } = await readJson(request, AdminUpdatePost)
          return (await mutation({ commit, message }, postUpdateCommitMessage({ id }))).updatePost({ id, ...command })
        }
        case 'DELETE ': {
          const { commit, message, ...command } = await readJson(request, AdminRemovePost)
          return (await mutation({ commit, message }, `albaz: remove ${id}`)).removePost({ id, ...command })
        }
        case 'POST move/plan': {
          const { destinationPath } = await readJson(request, AdminPlanMove)
          return admin.planPostContentMove(id, destinationPath)
        }
        case 'POST move': {
          const { commit, message, ...expected } = await readJson(request, AdminMoveContent)
          return (await mutation({ commit, message }, `albaz: move ${id} to ${expected.destinationPath}`)).movePostContent({ id, ...expected })
        }
        case 'GET log': return { id, ...await historyPage(url, id) }
        case 'GET dependencies/deployment': {
          const { manifest } = await admin.getSnapshot()
          const post = manifest.posts.find(entry => entry.id === id)
          if (! post) throw new PostNotFoundError(id)
          const paths = postDependencyPaths(post)
          const remote = await remoteReader((await deployment()).resolve)
          return { paths, ...await compareDependencies(admin.repository, remote, paths) }
        }
        case 'GET diff': {
          const ref = url.searchParams.get('ref')
          const git = ref !== null ? await openGit() : undefined
          const revision = git && ref !== null ? await git.resolveRef(ref) : undefined
          const reader = git && revision ? await git.reader(revision) : await remoteReader((await deployment()).resolve)
          const result = await comparePost(admin.repository, reader, id)
          if (! result.local && ! result.remote) throw new PostNotFoundError(id)
          return { ...result, ref: revision }
        }
      }
    }
    throw new HttpError(404, 'not_found', 'Unknown admin API endpoint')
  }
}

export const openAdminApi = async (options: AdminApiOptions) => {
  const repository = await openFileSystemRepository({ dataDir: options.dataDir })
  const { dataRoot } = repository
  return { dataRoot, dispatch: createAdminApi(createAdminService({ repository }), { ...options, dataDir: dataRoot }) }
}
