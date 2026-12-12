import { describe, expect, it } from 'vitest'
import { patchDiff, textDiff } from '../src/diff'

describe('unified diff', () => {
  it('keeps three context lines per change and preserves both line numbers across folds', () => {
    const original = Array.from({ length: 28 }, (_, i) => `line ${i + 1}`)
    const updated = [...original]
    updated.splice(20, 1)
    updated.splice(7, 1, 'replacement', 'inserted')
    const sections = textDiff(original.join('\n') + '\n', updated.join('\n') + '\n')!

    expect(sections.filter(section => section.folded).map(section => section.lines.map(line => line.oldNumber))).toEqual([
      [1, 2, 3, 4], [12, 13, 14, 15, 16, 17], [25, 26, 27, 28],
    ])
    expect(sections.flatMap(section => section.lines).filter(line => line.kind !== 'context')).toEqual([
      { kind: 'removed', oldNumber: 8, text: 'line 8' },
      { kind: 'added', newNumber: 8, text: 'replacement' },
      { kind: 'added', newNumber: 9, text: 'inserted' },
      { kind: 'removed', oldNumber: 21, text: 'line 21' },
    ])
    expect(sections[1].lines.at(-1)).toMatchObject({ oldNumber: 11, newNumber: 12 })
  })

  it('handles identical text, empty files, and a missing final newline without inventing a line number', () => {
    expect(textDiff('same\n', 'same\n')).toEqual([])
    expect(textDiff('', '\n')?.[0].lines).toEqual([{ kind: 'added', newNumber: 1, text: '' }])
    expect(textDiff('end', 'end\n')?.[0].lines).toEqual([
      { kind: 'removed', oldNumber: 1, text: 'end' },
      { kind: 'note', text: ' No newline at end of file' },
      { kind: 'added', newNumber: 1, text: 'end' },
    ])
  })

  it('reads Git patch ranges and treats header-like text inside a hunk as content', () => {
    const patch = ['diff --git a/example b/example', '--- a/example', '+++ b/example', '@@ -12,2 +14,2 @@',
      ' ', '--- removed', '+++ added', ''].join('\n')
    expect(patchDiff(patch)[0].lines).toEqual([
      { kind: 'context', oldNumber: 12, newNumber: 14, text: '' },
      { kind: 'removed', oldNumber: 13, text: '-- removed' },
      { kind: 'added', newNumber: 15, text: '++ added' },
    ])
    expect(patchDiff('diff --git a/example b/example\nold mode 100644\nnew mode 100755\n')).toEqual([])
  })
})
