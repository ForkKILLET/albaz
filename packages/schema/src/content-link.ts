export interface ContentLinkPost {
  route: {
    path: string
  }
  content: {
    path: string
  }
}

export type ResolvedContentLink<Post extends ContentLinkPost = ContentLinkPost> =
  | {
      kind: 'unchanged'
      href: string
      reason: 'empty' | 'external' | 'root-relative'
    }
  | {
      kind: 'same-document'
      href: string
      suffix: string
    }
  | {
      kind: 'relative'
      href: string
      contentPath: string
      suffix: string
      post?: Post
    }
  | {
      kind: 'invalid'
      href: string
      reason: 'invalid-encoding' | 'outside-data-root' | 'unsafe-path'
    }

const schemePattern = /^[A-Za-z][A-Za-z\d+.-]*:/

const splitPathAndSuffix = (href: string): [path: string, suffix: string] => {
  const queryIndex = href.indexOf('?')
  const hashIndex = href.indexOf('#')
  const suffixIndex = [queryIndex, hashIndex]
    .filter(index => index >= 0)
    .reduce((first, index) => Math.min(first, index), href.length)

  return [href.slice(0, suffixIndex), href.slice(suffixIndex)]
}

const decodePathSegment = (
  segment: string,
): { ok: true, value: string } | { ok: false, reason: 'invalid-encoding' | 'unsafe-path' } => {
  let value: string
  try {
    value = decodeURIComponent(segment)
  } catch {
    return { ok: false, reason: 'invalid-encoding' }
  }

  if (value.includes('/') || value.includes('\\') || /\p{Cc}/u.test(value)) {
    return { ok: false, reason: 'unsafe-path' }
  }

  return { ok: true, value }
}

/**
 * Resolves a link found in a content file against that file's `content.path`.
 *
 * The returned content path is decoded and normalized to the same representation
 * used by the manifest. Callers decide whether a matching post should become an
 * application route or whether the path should remain a data asset URL.
 */
export const resolveContentLink = <Post extends ContentLinkPost>(
  href: string,
  currentContentPath: string,
  postsByContentPath: ReadonlyMap<string, Post>,
): ResolvedContentLink<Post> => {
  if (! href) {
    return { kind: 'unchanged', href, reason: 'empty' }
  }
  if (schemePattern.test(href) || href.startsWith('//')) {
    return { kind: 'unchanged', href, reason: 'external' }
  }
  if (href.startsWith('/')) {
    return { kind: 'unchanged', href, reason: 'root-relative' }
  }

  const [relativePath, suffix] = splitPathAndSuffix(href)
  if (! relativePath) {
    return { kind: 'same-document', href, suffix }
  }
  if (relativePath.includes('\\')) {
    return { kind: 'invalid', href, reason: 'unsafe-path' }
  }

  const currentSegments = currentContentPath.split('/')
  currentSegments.pop()

  for (const encodedSegment of relativePath.split('/')) {
    if (! encodedSegment) {
      continue
    }

    const decoded = decodePathSegment(encodedSegment)
    if (! decoded.ok) {
      return { kind: 'invalid', href, reason: decoded.reason }
    }
    if (! decoded.value || decoded.value === '.') {
      continue
    }
    if (decoded.value === '..') {
      if (! currentSegments.length) {
        return { kind: 'invalid', href, reason: 'outside-data-root' }
      }
      currentSegments.pop()
      continue
    }

    currentSegments.push(decoded.value)
  }

  const contentPath = currentSegments.join('/')
  if (! contentPath) {
    return { kind: 'invalid', href, reason: 'outside-data-root' }
  }

  return {
    kind: 'relative',
    href,
    contentPath,
    suffix,
    post: postsByContentPath.get(contentPath),
  }
}
