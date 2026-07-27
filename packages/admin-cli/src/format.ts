import type {
  BlogSnapshot,
  MutationResult,
  PostSnapshot,
  RemovePostResult,
  ValidationReport,
} from '@albaz/admin-core'
import pc from 'picocolors'

type ManifestPost = BlogSnapshot['manifest']['posts'][number]

export interface BlogOverview {
  blog: BlogSnapshot['manifest']['blog']
  posts: {
    count: number
    lastUpdatedAt: string | null
  }
  manifestRevision: string
}

export interface HumanFormatOptions {
  color?: boolean
  locale?: Intl.LocalesArgument
  timeZone?: string
}

export interface PostCreatePreview {
  title: string
  summary: string
  tags: readonly string[]
  routePath: string
  contentPath: string
  mediaType: string
}

type Colors = ReturnType<typeof pc.createColors>

const colorsFor = (options?: HumanFormatOptions): Colors =>
  options?.color === undefined ? pc : pc.createColors(options.color)

const oneLine = (value: string): string =>
  value.replace(/\s*\r?\n\s*/g, ' ').trim()

const field = (colors: Colors, label: string, value: string): string =>
  `${colors.dim(`${label}:`)} ${value}`

const formatDate = (
  value: string,
  options?: HumanFormatOptions,
): string => new Intl.DateTimeFormat(options?.locale, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
  timeZone: options?.timeZone,
}).format(new Date(value))

const postSummary = (
  post: ManifestPost,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    `${colors.cyan('-')} ${colors.bold(oneLine(post.title) || '(untitled)')}`,
    `  ${field(colors, 'ID', colors.cyan(post.id))}`,
    `  ${field(colors, 'Route', colors.blue(post.route.path))}`,
    `  ${field(
      colors,
      'Content',
      `${post.content.path} (${post.content.mediaType})`,
    )}`,
    `  ${field(colors, 'Updated', formatDate(post.updatedAt, options))}`,
    `  ${field(
      colors,
      'Tags',
      post.tags.length ? colors.magenta(post.tags.join(', ')) : 'none',
    )}`,
  ].join('\n')
}

const postList = (
  posts: readonly ManifestPost[],
  manifestRevision: string,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    field(colors, 'Posts', colors.bold(posts.length)),
    field(colors, 'Manifest revision', colors.dim(manifestRevision)),
    ...(posts.length
      ? ['', posts.map(post => postSummary(post, options)).join('\n\n')]
      : []),
  ].join('\n')
}

export const formatSnapshot = (
  snapshot: BlogSnapshot,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    field(colors, 'Blog', colors.bold(oneLine(snapshot.manifest.blog.title))),
    postList(snapshot.manifest.posts, snapshot.revision, options),
  ].join('\n')
}

export const formatBlogOverview = (
  overview: BlogOverview,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    field(colors, 'Blog', colors.bold(oneLine(overview.blog.title))),
    field(colors, 'Posts', colors.bold(overview.posts.count)),
    field(
      colors,
      'Last updated',
      overview.posts.lastUpdatedAt
        ? formatDate(overview.posts.lastUpdatedAt, options)
        : colors.dim('none'),
    ),
    field(
      colors,
      'Manifest revision',
      colors.dim(overview.manifestRevision),
    ),
  ].join('\n')
}

export const formatPostList = (
  posts: readonly ManifestPost[],
  manifestRevision: string,
  options?: HumanFormatOptions,
): string => postList(posts, manifestRevision, options)

export const formatPost = (
  snapshot: PostSnapshot,
  options?: HumanFormatOptions,
): string => {
  const { post, content } = snapshot
  const colors = colorsFor(options)
  return [
    colors.bold(oneLine(post.title) || '(untitled)'),
    field(colors, 'ID', colors.cyan(post.id)),
    field(colors, 'Route', colors.blue(post.route.path)),
    field(colors, 'Content path', post.content.path),
    field(colors, 'Media type', post.content.mediaType),
    field(colors, 'Created', formatDate(post.createdAt, options)),
    field(colors, 'Updated', formatDate(post.updatedAt, options)),
    field(
      colors,
      'Tags',
      post.tags.length ? colors.magenta(post.tags.join(', ')) : 'none',
    ),
    field(
      colors,
      'Manifest revision',
      colors.dim(snapshot.manifestRevision),
    ),
    field(colors, 'Content revision', colors.dim(content.revision)),
    '',
    colors.bold('Content:'),
    content.text,
  ].join('\n')
}

export const formatPostCreatePreview = (
  post: PostCreatePreview,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    colors.bold('Post preview:'),
    colors.bold(oneLine(post.title) || '(untitled)'),
    field(
      colors,
      'Summary',
      oneLine(post.summary) || colors.dim('none'),
    ),
    field(colors, 'Route', colors.blue(post.routePath)),
    field(colors, 'Content path', post.contentPath),
    field(colors, 'Media type', post.mediaType),
    field(
      colors,
      'Tags',
      post.tags.length ? colors.magenta(post.tags.join(', ')) : 'none',
    ),
  ].join('\n')
}

export const formatValidation = (
  report: ValidationReport,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  const header = [
    field(
      colors,
      'Valid',
      report.valid ? colors.green('yes') : colors.red('no'),
    ),
    field(
      colors,
      'Issues',
      report.issues.length
        ? colors.yellow(report.issues.length)
        : colors.green(report.issues.length),
    ),
  ]
  if (! report.issues.length) return header.join('\n')

  return [
    ...header,
    '',
    ...report.issues.map(issue => {
      const location = [
        issue.postId && `post ${issue.postId}`,
        issue.path,
      ].filter(Boolean).join(', ')
      const severity = issue.severity.toUpperCase()
      const heading = issue.severity === 'error'
        ? colors.red(colors.bold(severity))
        : colors.yellow(colors.bold(severity))
      return [
        `${heading} ${colors.dim(`[${issue.code}]`)}${location ? ` (${location})` : ''}`,
        `  ${oneLine(issue.message)}`,
      ].join('\n')
    }),
  ].join('\n')
}

const changedFiles = (
  result: MutationResult,
  colors: Colors,
): string[] => result.changes.length
  ? [
      colors.bold('Changes:'),
      ...result.changes.map(change => {
        const kind = change.kind === 'created'
          ? colors.green(change.kind)
          : colors.yellow(change.kind)
        return `  ${colors.cyan('-')} ${kind}: ${change.path}`
      }),
    ]
  : [field(colors, 'Changes', colors.dim('none'))]

export const formatMutation = (
  summary: string,
  result: MutationResult,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    colors.green(colors.bold(summary)),
    field(colors, 'Manifest revision', colors.dim(result.manifestRevision)),
    ...(result.contentRevision
      ? [field(colors, 'Content revision', colors.dim(result.contentRevision))]
      : []),
    ...changedFiles(result, colors),
  ].join('\n')
}

export const formatCreatedPost = (
  result: MutationResult & { id: string },
  options?: HumanFormatOptions,
): string => formatMutation(`Post created: ${result.id}`, result, options)

export const formatRemovedPost = (
  id: string,
  result: RemovePostResult,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    formatMutation(`Post removed: ${id}`, result, options),
    field(colors, 'Content retained', result.retainedContentPath),
  ].join('\n')
}
