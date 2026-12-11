import { compareBlogs, comparePost, HttpBlogReader, openFileSystemAdmin } from '@albaz/admin-core'
import type { DeploymentEntry } from '@albaz/admin-core'
import { createTwoFilesPatch } from 'diff'
import pc from 'picocolors'
import type { CommandContext } from '../context'
import { AdminCliError } from '../errors'
import { parsePostFields } from '../post-fields'
import { formatPostSummary, formatContentStatus } from '../format'
import type { PostReference } from '../reference'
import { loadUserConfig } from '../config'
import { resolvePager, runPager, type PagerRunner } from '../pager'

type ResolveEndpoint = () => string | undefined | Promise<string | undefined>
interface DeploymentOptions { endpoint?: string, verify?: boolean }

const reader = async (options: DeploymentOptions, resolve: ResolveEndpoint) => {
  try {
    const endpoint = options.endpoint ?? await resolve()
    if (! endpoint) throw new AdminCliError('deployment_target_required', 'Specify --endpoint or configure an absolute data.endpoint or deployment.site')
    return new HttpBlogReader(endpoint)
  }
  catch (cause) {
    if (cause instanceof AdminCliError) throw cause
    throw new AdminCliError('deployment_target_unavailable', cause instanceof Error ? cause.message : String(cause), 1, { cause })
  }
}

const renderDeployment = (entry: DeploymentEntry, color: boolean) => {
  const colors = pc.createColors(color)
  const { state, differences, message } = entry.deployment
  const label = state === 'published' ? colors.green(state) : state === 'unknown' ? colors.red(state) : colors.yellow(state)
  return `Deployment: ${label}${differences.length ? ` (${differences.join(', ')})` : ''}${message ? ` — ${message}` : ''}`
}

export const listDeployedPosts = async (context: CommandContext, options: DeploymentOptions & { fields?: string, changed?: boolean }, resolve: ResolveEndpoint) => {
  const fields = options.fields?.split(',').map(field => field.trim())
  const selected = fields?.filter(field => field !== 'deployment')
  const localFields = selected?.length ? parsePostFields(selected.join(',')) : undefined
  const includeDeployment = ! fields || fields.includes('deployment')
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const remote = await reader(options, resolve)
  const report = await compareBlogs(admin.repository, remote, options)
  const entries = report.posts.filter(entry => ! options.changed || entry.deployment.state !== 'published')
  const posts = entries.map(({ post, deployment }) => ({ ...(fields ? Object.fromEntries((localFields ?? []).map(field => [field, post[field]])) : post), ...(includeDeployment ? { deployment } : {}) }))
  const human = [`Deployment: ${remote.endpoint.href}`, `Posts: ${posts.length}`, ...(report.error ? [`Remote unavailable: ${report.error}`] : []), ...entries.map(entry => {
    const summary = ! fields || localFields?.length ? formatPostSummary(entry.post, { color: context.color, fields: localFields }) : '-'
    return [summary, ...(includeDeployment ? [`  ${renderDeployment(entry, context.color)}`] : [])].join('\n')
  })].join('\n\n')
  context.write({ ...report, endpoint: remote.endpoint.href, count: posts.length, posts }, human)
}

export const deploymentStatus = async (context: CommandContext, options: DeploymentOptions, resolve: ResolveEndpoint) => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const remote = await reader(options, resolve)
  const local = await admin.getContentStatus()
  const report = await compareBlogs(admin.repository, remote, options)
  const counts = Object.fromEntries(['published', 'changed', 'unpublished', 'remote-only', 'unknown'].map(state => [state, report.posts.filter(entry => entry.deployment.state === state).length]))
  context.write({ ...local, deployment: { ...report, endpoint: remote.endpoint.href, counts } }, [formatContentStatus(local, { color: context.color }), `Deployment: ${remote.endpoint.href}`, ...Object.entries(counts).map(([state, count]) => `  ${count} ${state}`), ...(report.error ? [report.error] : [])].join('\n'))
}

export const diffDeployedPost = async (context: CommandContext, reference: PostReference, options: DeploymentOptions & { pager?: string | boolean }, resolve: ResolveEndpoint, pagerRunner: PagerRunner = runPager) => {
  const admin = await openFileSystemAdmin({ dataDir: context.dataDir })
  const remote = await reader(options, resolve)
  const snapshot = await admin.getSnapshot()
  const local = snapshot.manifest.posts.find(post => reference.kind === 'id' ? post.id === reference.value : post.route.path === reference.value)
  const candidate = local ?? await remote.readManifest().then(snapshot => snapshot.manifest.posts.find(post => reference.kind === 'id' ? post.id === reference.value : post.route.path === reference.value)).catch(cause => { throw new AdminCliError('deployment_unavailable', String(cause), 1, { cause }) })
  if (! candidate) throw new AdminCliError('post_not_found', `Post not found: ${reference.value}`)
  const result = await comparePost(admin.repository, remote, candidate.id).catch(cause => { throw new AdminCliError('deployment_unavailable', String(cause), 1, { cause }) })
  const metadata = (post: typeof result.local) => post ? `${JSON.stringify(post.post, null, 2)}\n` : ''
  const metadataDiff = createTwoFilesPatch('remote metadata', 'local metadata', metadata(result.remote), metadata(result.local))
  const contentDiff = createTwoFilesPatch(result.remote?.post.content.path ?? '/dev/null', result.local?.post.content.path ?? '/dev/null', result.remote?.content.text ?? '', result.local?.content.text ?? '')
  const diff = [metadataDiff, contentDiff].join('\n')
  const warning = result.remoteRevisionMismatch ? 'Warning: remote content does not match its manifest revision\n' : ''
  const text = `Deployment diff: ${candidate.title}\n${warning}${diff}`
  if (! context.json && options.pager !== false && (context.isTTY || typeof options.pager === 'string')) {
    const pager = resolvePager(options.pager, (await loadUserConfig()).pager)
    if (pager) {
      try { await pagerRunner(pager, text); return }
      catch { /* Display the completed comparison directly. */ }
    }
  }
  context.write({ ...result, endpoint: remote.endpoint.href, diff }, text)
}
