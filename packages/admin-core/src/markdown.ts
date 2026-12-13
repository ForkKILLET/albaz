import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import { parse, postprocess, preprocess } from 'micromark'
import { ContentDependency, resolveContentLink } from '@albaz/schema'
import path from 'node:path'

export interface MarkdownLink {
  href: string
  line?: number
}

interface LinkNode {
  type: 'link'
  url: string
  position?: {
    start: {
      line: number
    }
  }
}

interface LinkReferenceNode {
  type: 'linkReference'
  identifier: string
}

interface DefinitionNode {
  type: 'definition'
  identifier: string
  url: string
  position?: {
    start: {
      line: number
    }
  }
}

export const extractMarkdownLinks = (source: string): MarkdownLink[] => {
  const tree = unified().use(remarkParse).parse(source)
  const links: MarkdownLink[] = []
  const referencedDefinitions = new Set<string>()

  visit(tree, node => {
    if (node.type === 'link') {
      const link = node as LinkNode
      links.push({
        href: link.url,
        line: link.position?.start.line,
      })
    }
    else if (node.type === 'linkReference') {
      referencedDefinitions.add((node as LinkReferenceNode).identifier)
    }
  })

  visit(tree, node => {
    if (node.type !== 'definition') {
      return
    }

    const definition = node as DefinitionNode
    if (referencedDefinitions.has(definition.identifier)) {
      links.push({
        href: definition.url,
        line: definition.position?.start.line,
      })
    }
  })

  return links
}

export const scanMarkdownDependencies = (source: string, contentPath: string): string[] => {
  const tree = unified().use(remarkParse).parse(source)
  const definitions = new Map<string, string>()
  visit(tree, 'definition', (node: DefinitionNode) => {
    if (! definitions.has(node.identifier)) definitions.set(node.identifier, node.url)
  })
  const paths = new Set<string>()
  visit(tree, node => {
    const href = node.type === 'image' ? (node as unknown as LinkNode).url
      : node.type === 'imageReference' ? definitions.get((node as unknown as LinkReferenceNode).identifier) : undefined
    if (href === undefined) return
    const resolved = resolveContentLink(href, contentPath, new Map())
    if (resolved.kind === 'relative' && resolved.contentPath !== contentPath
      && ContentDependency.shape.path.safeParse(resolved.contentPath).success) paths.add(resolved.contentPath)
  })
  return [...paths].sort()
}

/** Patch destination tokens only, retaining labels, titles and formatting. */
export const rewriteMovedLinks = (source: string, from: string, to: string, oldTarget: string, newTarget: string) => {
  const tree = unified().use(remarkParse).parse(source)
  const nodes: { start: number, end: number, url: string }[] = []
  visit(tree, node => {
    if ((node.type === 'link' || node.type === 'image' || node.type === 'definition') && node.position) {
      nodes.push({ start: node.position.start.offset!, end: node.position.end.offset!, url: (node as { type: string, url: string }).url })
    }
  })
  const tokens = postprocess(parse().document().write(preprocess()(source, undefined, true)))
  const edits: { start: number, end: number, text: string }[] = []
  const warnings: string[] = []
  for (const [event, token] of tokens) {
    if (event !== 'enter' || ! ['resourceDestinationString', 'definitionDestinationString'].includes(token.type)) continue
    const { offset: start } = token.start
    const { offset: end } = token.end
    const node = nodes.filter(node => node.start <= start && node.end >= end)
      .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
    if (! node) continue
    const resolved = resolveContentLink(node.url, from, new Map())
    if (resolved.kind === 'invalid' && from !== to) {
      warnings.push(`Invalid relative link at line ${token.start.line}: ${node.url}`)
      continue
    }
    if (resolved.kind !== 'relative') continue
    const target = resolved.contentPath === oldTarget ? newTarget : resolved.contentPath
    const unchanged = resolveContentLink(node.url, to, new Map())
    if (unchanged.kind === 'relative' && unchanged.contentPath === target) continue
    const relative = path.posix.relative(path.posix.dirname(to), target)
    const encoded = relative.split('/').map(segment => encodeURIComponent(segment).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/')
    edits.push({ start, end, text: (encoded || './') + resolved.suffix.replace(/[\\()<>\s]/g, c => encodeURIComponent(c).replace(/[()]/g, p => `%${p.charCodeAt(0).toString(16)}`)) })
  }
  let text = source
  for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return { text, rewrittenLinks: edits.length, warnings }
}
