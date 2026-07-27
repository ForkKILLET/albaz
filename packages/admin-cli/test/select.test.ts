import { describe, expect, it } from 'vitest'

import { formatSelectMenu, runSelect } from '../src/select'

describe('interactive selection', () => {
  it('formats selected fields and semantic values', () => {
    const output = formatSelectMenu({
      message: 'Edit metadata',
      color: true,
      choices: [
        {
          value: 'title',
          label: 'Title',
          role: 'field',
          description: 'Current title',
          descriptionStyle: 'title',
        },
        {
          value: 'route',
          label: 'Route',
          role: 'field',
          description: 'notes/current.md',
          descriptionStyle: 'route',
        },
      ],
    }, 1)

    expect(output).toContain('\u001B[1mEdit metadata:\u001B[22m')
    expect(output).toContain('\u001B[1mCurrent title\u001B[22m')
    expect(output).toContain(
      '\u001B[36m›\u001B[39m \u001B[1mRoute:\u001B[22m',
    )
    expect(output).toContain(
      '  \u001B[2mTitle:\u001B[22m',
    )
    expect(output).toContain('\u001B[34mnotes/current.md\u001B[39m')
  })

  it('requires a TTY for the default arrow-key runner', async () => {
    await expect(runSelect({
      message: 'Edit metadata',
      choices: [{ value: 'save', label: 'Save' }],
    })).rejects.toMatchObject({
      code: 'interactive_tty_required',
    })
  })
})
