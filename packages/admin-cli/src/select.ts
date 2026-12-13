import {
  clearScreenDown,
  cursorTo,
  emitKeypressEvents,
  moveCursor,
} from 'node:readline'
import type { Key } from 'node:readline'

import pc from 'picocolors'

import { AdminCliError } from './errors'

export type SelectDescriptionStyle =
  | 'default'
  | 'route'
  | 'tags'
  | 'title'

export interface SelectChoice {
  value: string
  label: string
  role?: 'action' | 'field'
  description?: string
  descriptionStyle?: SelectDescriptionStyle
}

export interface SelectRequest {
  message: string
  choices: readonly SelectChoice[]
  initialValue?: string
  color?: boolean
}

export type SelectRunner = (request: SelectRequest) => Promise<string>

const oneLine = (value: string): string =>
  value.replace(/[\t\r\n]+/g, ' ').trim()

const formatDescription = (
  choice: SelectChoice,
  color: boolean,
  maxLength = Number.POSITIVE_INFINITY,
): string => {
  const descriptionRaw = oneLine(choice.description ?? '')
  const characters = [...descriptionRaw]
  const description = characters.length > maxLength
    ? `${characters.slice(0, Math.max(1, maxLength - 1)).join('')}…`
    : descriptionRaw
  if (! description) return ''
  const colors = pc.createColors(color)
  switch (choice.descriptionStyle) {
    case 'route': return colors.blue(description)
    case 'tags': return colors.magenta(description)
    case 'title': return colors.bold(description)
    default: return description
  }
}

export const formatSelectMenu = (
  request: SelectRequest,
  selectedIndex: number,
  terminalColumns?: number,
): string => {
  const colors = pc.createColors(request.color ?? pc.isColorSupported)
  return [
    colors.bold(`${request.message}:`),
    ...request.choices.map((choice, index) => {
      const selected = index === selectedIndex
      const marker = selected ? colors.cyan('›') : ' '
      const labelText = choice.role === 'field'
        ? `${choice.label}:`
        : choice.label
      const label = selected
        ? colors.bold(labelText)
        : choice.role === 'field'
          ? colors.dim(labelText)
          : labelText
      // Use half of the remaining columns: any Unicode code point can occupy
      // two terminal cells, so the menu remains one physical row per choice.
      const maxDescriptionLength = terminalColumns === undefined
        ? Number.POSITIVE_INFINITY
        : Math.max(
          4,
          Math.floor((terminalColumns - labelText.length - 4) / 2),
        )
      const description = formatDescription(
        choice,
        request.color ?? pc.isColorSupported,
        maxDescriptionLength,
      )
      return `${marker} ${label}${description ? `  ${description}` : ''}`
    }),
  ].join('\n')
}

const ttyRequired = () => new AdminCliError(
  'interactive_tty_required',
  'Interactive selection requires a TTY',
)

export const runSelect: SelectRunner = request => new Promise(
  (resolve, reject) => {
    const input = process.stdin
    const output = process.stderr
    if (! input.isTTY || ! output.isTTY || ! input.setRawMode) {
      reject(ttyRequired())
      return
    }
    if (! request.choices.length) {
      reject(new AdminCliError(
        'select_choices_empty',
        'Interactive selection requires at least one choice',
      ))
      return
    }

    let selectedIndex = Math.max(
      0,
      request.choices.findIndex(choice =>
        choice.value === request.initialValue),
    )
    const lineCount = request.choices.length + 1
    const wasRaw = input.isRaw
    const wasFlowing = input.readableFlowing
    let rendered = false

    const clear = () => {
      if (! rendered) return
      moveCursor(output, 0, -lineCount)
      cursorTo(output, 0)
      clearScreenDown(output)
      rendered = false
    }

    const render = () => {
      clear()
      output.write(`${formatSelectMenu(
        request,
        selectedIndex,
        output.columns,
      )}\n`)
      rendered = true
    }

    const cleanup = () => {
      clear()
      input.off('keypress', onKeypress)
      input.setRawMode(wasRaw)
      if (wasFlowing !== true) input.pause()
    }

    const finish = (error?: Error) => {
      cleanup()
      if (error) reject(error)
      else resolve(request.choices[selectedIndex]!.value)
    }

    const onKeypress = (_text: string, key: Key) => {
      if (key.ctrl && key.name === 'c') {
        finish(new AdminCliError(
          'interactive_cancelled',
          'Interactive selection cancelled',
          130,
        ))
        return
      }
      if (key.name === 'escape') {
        finish(new AdminCliError(
          'interactive_cancelled',
          'Interactive selection cancelled',
          130,
        ))
        return
      }
      if (key.name === 'up') {
        selectedIndex = (
          selectedIndex - 1 + request.choices.length
        ) % request.choices.length
        render()
      }
      else if (key.name === 'down') {
        selectedIndex = (selectedIndex + 1) % request.choices.length
        render()
      }
      else if (key.name === 'home') {
        selectedIndex = 0
        render()
      }
      else if (key.name === 'end') {
        selectedIndex = request.choices.length - 1
        render()
      }
      else if (key.name === 'return' || key.name === 'enter') {
        finish()
      }
    }

    emitKeypressEvents(input)
    input.setRawMode(true)
    input.resume()
    input.on('keypress', onKeypress)
    render()
  },
)
