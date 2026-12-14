export interface FileNode {
  path: string
  name: string
  children?: FileNode[]
  matchBelow?: boolean
  highlights?: { start: number, text: string, hit: boolean }[]
}

export const buildFileTree = (paths: readonly string[], locale: string): FileNode[] => {
  const root: FileNode[] = []
  const directories = new Map<string, FileNode[]>()
  for (const path of paths) {
    const parts = path.split('/')
    let children = root
    let prefix = ''
    for (const name of parts.slice(0, -1)) {
      prefix = prefix ? prefix + '/' + name : name
      let next = directories.get(prefix)
      if (! next) {
        next = []
        children.push({ path: prefix, name, children: next })
        directories.set(prefix, next)
      }
      children = next
    }
    children.push({ path, name: parts.at(-1)! })
  }
  const collator = new Intl.Collator(locale, { numeric: true })
  const sort = (nodes: FileNode[]): FileNode[] => {
    nodes.sort((a, b) => Number(!! b.children) - Number(!! a.children) || collator.compare(a.name, b.name))
    for (const node of nodes) if (node.children) sort(node.children)
    return nodes
  }
  return sort(root)
}

export const searchFileTree = (nodes: FileNode[], query: string, locale: string): FileNode[] => {
  if (! query) return nodes
  type Result = { node: FileNode, firstHit: number }
  const filter = (node: FileNode, context: boolean): Result | undefined => {
    const path = node.path.toLocaleLowerCase(locale)
    const offset = path.lastIndexOf('/') + 1
    // Only consider matches that reach this name, not a parent segment.
    const first = path.indexOf(query, Math.max(0, offset - query.length + 1))
    const direct = first !== -1
    const children = node.children?.flatMap(child => filter(child, context || direct) ?? [])
    const suffix = children?.reduce((start, child) => Math.min(start, child.firstHit), Infinity) ?? Infinity
    const firstHit = direct ? Math.min(first, suffix) : suffix
    const matched = firstHit !== Infinity
    if (! matched && ! context) return

    // A path query can span rows. A hit ending below this row covers its suffix.
    const highlights: FileNode['highlights'] = []
    let cursor = 0
    const append = (end: number, hit: boolean) => {
      if (end <= cursor) return
      highlights.push({ start: cursor, text: node.name.slice(cursor, end), hit })
      cursor = end
    }
    for (let pos = first; pos !== -1; pos = path.indexOf(query, pos + query.length)) {
      append(pos - offset, false)
      append(pos + query.length - offset, true)
    }
    append(Math.min(suffix - offset, node.name.length), false)
    append(node.name.length, true)
    return { node: { ...node, children: children?.map(child => child.node), matchBelow: matched, highlights }, firstHit }
  }
  return nodes.flatMap(node => filter(node, false)?.node ?? [])
}
