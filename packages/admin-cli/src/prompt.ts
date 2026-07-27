import { createInterface } from 'node:readline/promises'
import pc from 'picocolors'

export interface PromptRequest {
  message: string
  defaultValue?: string
  color?: boolean
  style?: 'field' | 'title'
  validate?(value: string): string | undefined
}

export type PromptRunner = (request: PromptRequest) => Promise<string>

export const formatPrompt = ({
  message,
  defaultValue,
  color = pc.isColorSupported,
  style = 'field',
}: PromptRequest): string => {
  const colors = pc.createColors(color)
  const suffix = defaultValue === undefined ? ': ' : ` [${defaultValue}]: `
  const text = `${message}${suffix}`
  return style === 'title' ? colors.bold(text) : colors.dim(text)
}

export const formatPromptIssue = (
  issue: string,
  color = pc.isColorSupported,
): string => {
  const colors = pc.createColors(color)
  return `${colors.red(colors.bold('Invalid value:'))} ${issue}\n`
}

export const runPrompt: PromptRunner = async request => {
  const {
    defaultValue,
    validate,
    color,
  } = request
  const readline = createInterface({
    input: process.stdin,
    output: process.stderr,
  })
  try {
    while (true) {
      const answer = (await readline.question(formatPrompt(request))).trim()
      const value = answer || defaultValue || ''
      const issue = validate?.(value)
      if (! issue) return value
      process.stderr.write(formatPromptIssue(issue, color))
    }
  }
  finally {
    readline.close()
  }
}
