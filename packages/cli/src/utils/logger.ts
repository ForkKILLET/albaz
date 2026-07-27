import colors from 'picocolors'
import getAnsiRegex from 'ansi-regex'
import * as Vite from 'vite'

import { CliError } from '../errors'

export interface LoggerOptions {
  topic: string
  timeStamp?: boolean
  debug?: boolean
}

export type LogType = Vite.LogType | 'debug'

const LEVEL_COLOR_MAP = {
  debug: 'magenta',
  info: 'blue',
  warn: 'yellow',
  error: 'red',
} as const satisfies Record<LogType, string>

export interface Logger extends Vite.Logger {
  debug: (msg: string) => void
  fatal: (msg: string) => never
  task: <T>(msg: string, task: () => Promise<T>) => Promise<T>
}

export const createLogger = ({ topic, debug: debugEnabled = false }: LoggerOptions): Logger => {
  const viteLogger = Vite.createLogger('info', {
    allowClearScreen: false,
  })

  const formatTimeStamp = () => `${colors.dim(new Date().toISOString())} `

  const getFormat = (level: LogType) => {
    const header = `${colors.bold(topic)} [${colors[LEVEL_COLOR_MAP[level]](level[0].toUpperCase())}] `
    return (msg: string) => formatTimeStamp() + header + msg
  }

  const { length: prefixWidth } = getFormat('info')('').replace(getAnsiRegex(), '')
  const newlinePadding = '\n' + ' '.repeat(prefixWidth)

  const getOutput = (level: LogType) => {
    const format = getFormat(level)
    return (msg: string) => console.error(format(msg))
  }

  const spacedAnsiRegexPattern = `\\s*((${getAnsiRegex().source})*)\\s*`
  const ansiTrimStartRegex = new RegExp(`^${spacedAnsiRegexPattern}`)
  const ansiTrimEndRegex = new RegExp(`${spacedAnsiRegexPattern}$`)

  const getOutputM = (level: LogType) => {
    const output = getOutput(level)
    return (msg: string) => output(msg
      .replace(ansiTrimStartRegex, (_, ansi: string) => ansi)
      .replace(ansiTrimEndRegex, (_, ansi: string) => ansi)
      .replace(/\n/g, newlinePadding)
    )
  }

  const debug = debugEnabled ? getOutputM('debug') : () => {}
  const info = getOutputM('info')
  const warn = getOutputM('warn')
  const error = getOutputM('error')

  const fatal: (msg: string) => never = msg => {
    error(msg)
    throw new CliError(msg)
  }

  const task = async <T>(msg: string, task: () => Promise<T>): Promise<T> => {
    info(`${msg}...`)
    try {
      return await task()
    }
    catch (err) {
      if (err instanceof CliError) throw err
      fatal(`error ${msg}:\n${err}`)
    }
  }

  const logger: Logger = {
    ...viteLogger,
    debug,
    info,
    warn,
    error,
    fatal,
    task,
  }

  return logger
}

const debugEnabled = /^(1|true)$/i.test(process.env.ALBAZ_DEBUG ?? '')

export const logger: Logger = createLogger({
  topic: colors.whiteBright('albaz'),
  debug: debugEnabled,
})

export const viteLogger: Logger = createLogger({
  topic: colors.cyan('vite '),
  debug: debugEnabled,
})
