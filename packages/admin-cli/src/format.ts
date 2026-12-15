import type {
  BlogSnapshot,
  ContentStatusReport,
  ContentSyncResult,
  MutationResult,
  PostSnapshot,
  RemovePostResult,
  ValidationReport,
} from '@albaz/admin-core'
import pc from 'picocolors'

import {
  DEFAULT_POST_GET_FIELDS,
  DEFAULT_POST_LIST_FIELDS,
} from './post-fields'
import type { PostField } from './post-fields'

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

export interface PostListFormatOptions extends HumanFormatOptions {
  fields?: readonly PostField[]
}

export interface PostFormatOptions extends HumanFormatOptions {
  fields?: readonly PostField[]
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

export const formatPostSummary = (
  post: ManifestPost,
  options?: PostListFormatOptions,
): string => {
  const colors = colorsFor(options)
  const fields = options?.fields ?? DEFAULT_POST_LIST_FIELDS
  const details = fields.flatMap(selected => {
    switch (selected) {
      case 'id':
        return [field(colors, 'ID', colors.cyan(post.id))]
      case 'title':
        return []
      case 'summary':
        return [field(
          colors,
          'Summary',
          oneLine(post.summary) || colors.dim('none'),
        )]
      case 'route':
        return [field(colors, 'Route', colors.blue(post.route.path))]
      case 'content':
        return [field(
          colors,
          'Content',
          `${post.content.path} (${post.content.mediaType})`,
        )]
      case 'createdAt':
        return [field(colors, 'Created', formatDate(post.createdAt, options))]
      case 'updatedAt':
        return [field(colors, 'Updated', formatDate(post.updatedAt, options))]
      case 'tags':
        return [field(
          colors,
          'Tags',
          post.tags.length ? colors.magenta(post.tags.join(', ')) : 'none',
        )]
    }
  })
  const title = fields.includes('title')
    ? colors.bold(oneLine(post.title) || '(untitled)')
    : undefined
  const [firstDetail, ...remainingDetails] = details

  if (title) {
    return [
      `${colors.cyan('-')} ${title}`,
      ...details.map(detail => `  ${detail}`),
    ].join('\n')
  }
  return [
    `${colors.cyan('-')} ${firstDetail}`,
    ...remainingDetails.map(detail => `  ${detail}`),
  ].join('\n')
}

const postList = (
  posts: readonly ManifestPost[],
  manifestRevision: string,
  options?: PostListFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    field(colors, 'Posts', colors.bold(posts.length)),
    field(colors, 'Manifest revision', colors.dim(manifestRevision)),
    ...(posts.length
      ? ['', posts.map(post => formatPostSummary(post, options)).join('\n\n')]
      : []),
  ].join('\n')
}

export const formatBlogOverview = (
  overview: BlogOverview,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return [
    field(colors, 'Blog', colors.bold(oneLine(overview.blog.title))),
    ...(overview.blog.favicon ? [field(colors, 'Favicon', oneLine(overview.blog.favicon))] : []),
    field(
      colors,
      'Footer',
      overview.blog.footer ? colors.green('configured') : colors.dim('none'),
    ),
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
  options?: PostListFormatOptions,
): string => postList(posts, manifestRevision, options)

export const formatPost = (
  snapshot: PostSnapshot,
  options?: PostFormatOptions,
): string => {
  const { post, content } = snapshot
  const colors = colorsFor(options)
  const fields = options?.fields ?? DEFAULT_POST_GET_FIELDS
  const metadata = fields.flatMap(selected => {
    switch (selected) {
      case 'id':
        return [field(colors, 'ID', colors.cyan(post.id))]
      case 'title':
        return [colors.bold(oneLine(post.title) || '(untitled)')]
      case 'summary':
        return [field(
          colors,
          'Summary',
          oneLine(post.summary) || colors.dim('none'),
        )]
      case 'route':
        return [field(colors, 'Route', colors.blue(post.route.path))]
      case 'content':
        return [
          field(colors, 'Content path', post.content.path),
          field(colors, 'Media type', post.content.mediaType),
        ]
      case 'createdAt':
        return [field(colors, 'Created', formatDate(post.createdAt, options))]
      case 'updatedAt':
        return [field(colors, 'Updated', formatDate(post.updatedAt, options))]
      case 'tags':
        return [field(
          colors,
          'Tags',
          post.tags.length ? colors.magenta(post.tags.join(', ')) : 'none',
        )]
    }
  })
  return [
    ...metadata,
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

const contentState = (
  state: ContentStatusReport['posts'][number]['state'],
  colors: Colors,
): string => {
  switch (state) {
    case 'clean':
      return colors.green(state)
    case 'modified':
    case 'uninitialized':
      return colors.yellow(state)
    case 'missing':
    case 'outside-data-root':
    case 'unreadable':
      return colors.red(state)
  }
}

export const formatContentStatus = (
  report: ContentStatusReport,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  const pending = report.posts.filter(post => post.state !== 'clean')
  return [
    field(
      colors,
      'Content',
      report.clean ? colors.green('clean') : colors.yellow('changes pending'),
    ),
    field(colors, 'Posts', colors.bold(report.posts.length)),
    field(
      colors,
      'Pending',
      pending.length ? colors.yellow(pending.length) : colors.green(0),
    ),
    field(
      colors,
      'Manifest revision',
      colors.dim(report.manifestRevision),
    ),
    ...(pending.length
      ? [
          '',
          pending.map(post => [
            `${colors.cyan('-')} ${colors.bold(post.routePath)}`,
            `  ${field(colors, 'State', contentState(post.state, colors))}`,
            `  ${field(colors, 'Content', post.contentPath)}`,
            ...(post.message
              ? [`  ${field(colors, 'Message', oneLine(post.message))}`]
              : []),
          ].join('\n')).join('\n\n'),
        ]
      : []),
  ].join('\n')
}

export const formatContentSync = (
  result: ContentSyncResult,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  const changedPosts = result.posts.filter(post => post.state !== 'clean')
  return [
    changedPosts.length
      ? colors.green(colors.bold(`Content synchronized: ${changedPosts.length}`))
      : colors.green(colors.bold('Content already synchronized')),
    field(
      colors,
      'Manifest revision',
      colors.dim(result.manifestRevision),
    ),
    ...(changedPosts.length
      ? [
          colors.bold('Posts:'),
          ...changedPosts.map(post => {
            const state = post.state === 'initialized'
              ? colors.cyan(post.state)
              : colors.yellow(post.state)
            return `  ${colors.cyan('-')} ${post.routePath}: ${state}`
          }),
        ]
      : []),
    ...changedFiles(result, colors),
  ].join('\n')
}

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
  routePath: string,
  result: MutationResult & { id: string },
  options?: HumanFormatOptions,
): string => formatMutation(`Post created: ${routePath}`, result, options)

export const formatUpdateCancelled = (
  selector: string,
  options?: HumanFormatOptions,
): string => {
  const colors = colorsFor(options)
  return colors.yellow(`Post update cancelled: ${selector}`)
}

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
