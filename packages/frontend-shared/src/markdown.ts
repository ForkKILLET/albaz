import rehypeSlug from 'rehype-slug'
import rehypeStringify from 'rehype-stringify'
import remarkEmoji from 'remark-emoji'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified, type Plugin } from 'unified'
import { visit } from 'unist-util-visit'

export type MarkdownLinkKind = 'image' | 'link'
export type MarkdownHrefResolver = (
  href: string,
  kind: MarkdownLinkKind,
) => string

const rewriteMarkdownLinks = (
  resolveHref: MarkdownHrefResolver,
): Plugin => () => tree => {
  const linkDefinitions = new Set<string>()
  const imageDefinitions = new Set<string>()

  visit(tree, node => {
    if (node.type === 'linkReference') {
      linkDefinitions.add((node as {
        type: 'linkReference'
        identifier: string
      }).identifier)
    }
    else if (node.type === 'imageReference') {
      imageDefinitions.add((node as {
        type: 'imageReference'
        identifier: string
      }).identifier)
    }
  })

  visit(tree, node => {
    if (node.type === 'link' || node.type === 'image') {
      const linkedNode = node as {
        type: MarkdownLinkKind
        url: string
      }
      linkedNode.url = resolveHref(linkedNode.url, linkedNode.type)
    }
    else if (node.type === 'definition') {
      const definition = node as {
        type: 'definition'
        identifier: string
        url: string
      }
      const kind = linkDefinitions.has(definition.identifier)
        ? 'link'
        : imageDefinitions.has(definition.identifier)
          ? 'image'
          : null
      if (kind) {
        definition.url = resolveHref(definition.url, kind)
      }
    }
  })
}

export const renderMarkdown = (
  source: string,
  resolveHref: MarkdownHrefResolver,
): Promise<string> => unified()
  .use(remarkParse)
  .use(remarkEmoji)
  .use(rewriteMarkdownLinks(resolveHref))
  .use(remarkRehype)
  .use(rehypeSlug)
  .use(rehypeStringify)
  .process(source)
  .then(String)
