import { parsePatch, structuredPatch } from 'diff'
import type { StructuredPatchHunk } from 'diff'

type DiffKind = 'context' | 'added' | 'removed' | 'note'

interface DiffLine {
  kind: DiffKind
  text: string
  oldNumber?: number
  newNumber?: number
}

interface DiffSection {
  folded?: boolean
  lines: DiffLine[]
}

const context = 3

const diffSections = ({ oldStart, newStart, lines }: StructuredPatchHunk): DiffSection[] => {
  let oldNumber = oldStart
  let newNumber = newStart
  const numbered: DiffLine[] = lines.map(line => {
    const text = line.slice(1)
    switch (line[0]) {
      case '+': return { kind: 'added', text, newNumber: newNumber++ }
      case '-': return { kind: 'removed', text, oldNumber: oldNumber++ }
      case '\\': return { kind: 'note', text }
      default: return { kind: 'context', text, oldNumber: oldNumber++, newNumber: newNumber++ }
    }
  })
  const sections: DiffSection[] = []
  let visibleStart = 0
  for (let start = 0; start < numbered.length;) {
    if (numbered[start].kind !== 'context') { start++; continue }
    let end = start + 1
    while (end < numbered.length && numbered[end].kind === 'context') end++
    const foldStart = start === 0 ? start : start + context
    const foldEnd = end === numbered.length ? end : end - context
    if (foldStart < foldEnd) {
      if (visibleStart < foldStart) sections.push({ lines: numbered.slice(visibleStart, foldStart) })
      sections.push({ folded: true, lines: numbered.slice(foldStart, foldEnd) })
      visibleStart = foldEnd
    }
    start = end
  }
  if (visibleStart < numbered.length) sections.push({ lines: numbered.slice(visibleStart) })
  return sections
}

export const textDiff = (before: string, after: string) =>
  structuredPatch('', '', before, after, undefined, undefined, { context: Infinity, timeout: 150 })?.hunks.flatMap(diffSections)

export const patchDiff = (patch: string) => {
  try { return parsePatch(patch).flatMap(file => file.hunks.flatMap(diffSections)) }
  catch { return [] } // The viewer shows the original Git output if there are no recognized hunks.
}
