import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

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
