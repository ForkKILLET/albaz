import type {
  Argument,
  CommandUnknownOpts,
  Option,
} from '@commander-js/extra-typings'

export type CompletionShell = 'bash' | 'zsh'

const BASH_COMPLETION = [
  '_albaz_completion() {',
  '  local current value group display',
  '  current="${COMP_WORDS[COMP_CWORD]}"',
  '  COMPREPLY=()',
  '  while IFS=$\'\\t\' read -r value group display; do',
  '    [[ "$value" == "$current"* ]] && COMPREPLY+=("$value")',
  '  done < <(albaz __complete -- "$COMP_CWORD" "${COMP_WORDS[@]}")',
  '}',
  '',
  'complete -o bashdefault -o default -F _albaz_completion albaz',
  '',
].join('\n')

const ZSH_COMPLETION = [
  '#compdef albaz',
  '',
  'if (( ! $+functions[compdef] )); then',
  '  autoload -Uz compinit',
  '  compinit',
  'fi',
  '',
  '_albaz_completion() {',
  '  local value group display',
  '  local -a command_values command_displays',
  '  local -a option_values option_displays',
  '  local -a value_values value_displays',
  '  while IFS=$\'\\t\' read -r value group display; do',
  '    case "$group" in',
  '      command)',
  '        command_values+=("$value")',
  '        command_displays+=("$display")',
  '        ;;',
  '      option)',
  '        option_values+=("$value")',
  '        option_displays+=("$display")',
  '        ;;',
  '      *)',
  '        value_values+=("$value")',
  '        value_displays+=("$display")',
  '        ;;',
  '    esac',
  '  done < <(albaz __complete -- "$((CURRENT - 1))" "${words[@]}")',
  '  local added=0',
  '  if (( ${#command_values[@]} )); then',
  '    compadd -l -V albaz-commands -d command_displays -- "${command_values[@]}"',
  '    added=1',
  '  fi',
  '  if (( ${#value_values[@]} )); then',
  '    compadd -l -V albaz-values -d value_displays -- "${value_values[@]}"',
  '    added=1',
  '  fi',
  '  if (( ${#option_values[@]} )); then',
  '    compadd -l -V albaz-options -d option_displays -- "${option_values[@]}"',
  '    added=1',
  '  fi',
  '  if (( ! added )); then',
  '    _files',
  '  fi',
  '}',
  '',
  'compdef _albaz_completion albaz',
  '',
].join('\n')

export const generateCompletionScript = (
  shell: CompletionShell,
): string => shell === 'bash' ? BASH_COMPLETION : ZSH_COMPLETION

const commandOptions = (command: CommandUnknownOpts): Option[] => {
  const options: Option[] = []
  for (
    let current: CommandUnknownOpts | null = command;
    current;
    current = current.parent
  ) {
    options.push(...current.options)
  }
  return options
}

const findOption = (
  command: CommandUnknownOpts,
  token: string,
): Option | undefined => {
  const flag = token.includes('=') ? token.slice(0, token.indexOf('=')) : token
  return commandOptions(command).find(option =>
    option.short === flag || option.long === flag)
}

interface CompletionState {
  command: CommandUnknownOpts
  positionalCount: number
  valueOption?: Option
}

const completionState = (
  program: CommandUnknownOpts,
  words: readonly string[],
): CompletionState => {
  let command = program
  let positionalCount = 0
  let valueOption: Option | undefined
  let positionalOnly = false

  for (const token of words) {
    if (valueOption) {
      if (valueOption.variadic && token.startsWith('-')) {
        valueOption = undefined
      }
      else {
        if (! valueOption.variadic) valueOption = undefined
        continue
      }
    }

    if (token === '--') {
      positionalOnly = true
      continue
    }

    if (! positionalOnly && token.startsWith('-')) {
      const option = findOption(command, token)
      if (
        option
        && ! token.includes('=')
        && (option.required || option.optional)
      ) {
        valueOption = option
      }
      continue
    }

    const subcommand = command.commands.find(candidate =>
      candidate.name() === token || candidate.aliases().includes(token))
    if (subcommand) {
      command = subcommand
      positionalCount = 0
    }
    else {
      positionalCount += 1
    }
  }

  return { command, positionalCount, valueOption }
}

export interface CompletionCandidate {
  group: 'command' | 'option' | 'value'
  value: string
  label?: string
  description?: string
}

export interface ArgumentCompletionContext {
  argument: Argument
  command: CommandUnknownOpts
  current: string
}

export type ArgumentCompletionProvider = (
  context: ArgumentCompletionContext,
) =>
  | readonly CompletionCandidate[]
  | Promise<readonly CompletionCandidate[]>

export interface OptionCompletionContext {
  option: Option
  command: CommandUnknownOpts
  current: string
}

export type OptionCompletionProvider = (
  context: OptionCompletionContext,
) =>
  | readonly CompletionCandidate[]
  | Promise<readonly CompletionCandidate[]>

export interface CompletionCandidateOptions {
  completeArgument?: ArgumentCompletionProvider
  completeOption?: OptionCompletionProvider
}

const unique = (
  candidates: readonly CompletionCandidate[],
): CompletionCandidate[] => [
  ...new Map(candidates.map(candidate => [candidate.value, candidate])).values(),
]

const visibleOptions = (command: CommandUnknownOpts): Option[] => {
  const help = command.createHelp()
  return [
    ...help.visibleOptions(command),
    ...help.visibleGlobalOptions(command),
  ]
}

export const completionCandidates = async (
  program: CommandUnknownOpts,
  cursorIndex: number,
  words: readonly string[],
  {
    completeArgument,
    completeOption,
  }: CompletionCandidateOptions = {},
): Promise<CompletionCandidate[]> => {
  const current = words[cursorIndex] ?? ''
  const completed = words.slice(1, Math.max(1, cursorIndex))
  const state = completionState(program, completed)

  if (state.valueOption && ! current.startsWith('-')) {
    const choices = (state.valueOption.argChoices ?? [])
      .filter(candidate => candidate.startsWith(current))
      .map(value => ({ value, group: 'value' as const }))
    if (choices.length) return choices
    return [...await completeOption?.({
      option: state.valueOption,
      command: state.command,
      current,
    }) ?? []]
  }

  const argument = state.command.registeredArguments[
    Math.min(
      state.positionalCount,
      state.command.registeredArguments.length - 1,
    )
  ]
  if (
    argument?.argChoices
    && ! current.startsWith('-')
    && (
      state.positionalCount < state.command.registeredArguments.length
      || argument.variadic
    )
  ) {
    return argument.argChoices
      .filter(candidate => candidate.startsWith(current))
      .map(value => ({ value, group: 'value' }))
  }

  const argumentValues = argument
    && ! current.startsWith('-')
    && (
      state.positionalCount < state.command.registeredArguments.length
      || argument.variadic
    )
    ? await completeArgument?.({
      argument,
      command: state.command,
      current,
    }) ?? []
    : []

  const help = state.command.createHelp()
  const commands = help.visibleCommands(state.command)
    .flatMap(command =>
      [command.name(), ...command.aliases()].map(value => ({
        value,
        group: 'command' as const,
        description: command.description(),
      })))
  const options = visibleOptions(state.command).flatMap(option => {
    const flags = [option.short, option.long]
      .filter((value): value is string => Boolean(value))
    const matches = flags.filter(flag => flag.startsWith(current))
    if (! matches.length) return []
    const value = matches.find(flag => flag === current)
      ?? (current.startsWith('--')
        ? matches.find(flag => flag.startsWith('--'))
        : current.startsWith('-')
          ? matches.find(flag => ! flag.startsWith('--'))
          : undefined)
      ?? option.long
      ?? option.short
    if (! value) return []
    return [{
      value,
      label: flags.join(', '),
      group: 'option' as const,
      description: option.description,
    }]
  })

  return unique(commands)
    .filter(candidate => candidate.value.startsWith(current))
    .sort((left, right) => left.value.localeCompare(right.value))
    .concat(
      unique(argumentValues)
        .filter(candidate => candidate.value.startsWith(current))
        .sort((left, right) => left.value.localeCompare(right.value)),
      unique(options)
        .sort((left, right) =>
          (left.label ?? left.value).localeCompare(right.label ?? right.value)),
    )
}

const oneLine = (value: string): string =>
  value.replace(/[\t\r\n]+/g, ' ').trim()

export const formatCompletionCandidates = (
  candidates: readonly CompletionCandidate[],
): string => {
  if (! candidates.length) return ''
  const labels = candidates.map(candidate => oneLine(
    candidate.label ?? candidate.value,
  ))
  const width = Math.max(...labels.map(label => label.length))
  return `${candidates
    .map((candidate, index) => {
      const description = oneLine(candidate.description ?? '')
      const display = description
        ? `${labels[index]!.padEnd(width)} -- ${description}`
        : labels[index]!
      return `${candidate.value}\t${candidate.group}\t${display}`
    })
    .join('\n')}\n`
}
