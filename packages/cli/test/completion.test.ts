import { describe, expect, it } from 'vitest'

import {
  completionCandidates,
  formatCompletionCandidates,
  generateCompletionScript,
} from '../src/completion'
import { createCli } from '../src/program'

describe('CLI shell completion', () => {
  it.each(['bash', 'zsh'] as const)(
    'generates a %s script which registers albaz',
    shell => {
      const script = generateCompletionScript(shell)

      expect(script).toContain('albaz __complete --')
      if (shell === 'zsh') {
        expect(script).toContain('autoload -Uz compinit')
        expect(script.match(/compadd -l /g)).toHaveLength(3)
      }
      expect(script).toMatch(
        shell === 'bash'
          ? /complete .* albaz\n$/
          : /compdef _albaz_completion albaz\n$/,
      )
    },
  )

  it('completes visible root and nested commands from the Commander tree', () => {
    const cli = createCli()

    expect(completionCandidates(cli, 1, ['albaz', 'po'])).toEqual([{
      group: 'command',
      value: 'post',
      description: 'inspect and mutate posts',
    }])
    expect(completionCandidates(cli, 2, ['albaz', 'post', 'e']))
      .toEqual([{
        group: 'command',
        value: 'edit',
        description: 'edit post content with a text editor',
      }])
    expect(completionCandidates(cli, 1, ['albaz', '']).map(({ value }) => value))
      .toContain('completion')
    expect(completionCandidates(cli, 1, ['albaz', '']).map(({ value }) => value))
      .not.toContain('__complete')
  })

  it('completes declared option choices', () => {
    const cli = createCli()

    expect(completionCandidates(
      cli,
      2,
      ['albaz', 'completion', ''],
    )).toEqual([
      { group: 'value', value: 'bash' },
      { group: 'value', value: 'zsh' },
    ])
    expect(completionCandidates(
      cli,
      3,
      ['albaz', 'dev', '--data-mode', ''],
    )).toEqual([
      { group: 'value', value: 'static' },
      { group: 'value', value: 'direct' },
      { group: 'value', value: 'proxy' },
    ])
    expect(completionCandidates(
      cli,
      3,
      ['albaz', 'post', 'edit', '--m'],
    )).toEqual([{
      group: 'option',
      value: '--media-type',
      label: '--media-type',
      description: 'content media type',
    }])
  })

  it('places merged options after commands for an empty word', () => {
    const cli = createCli()
    const candidates = completionCandidates(cli, 1, ['albaz', ''])
    const firstOption = candidates.findIndex(({ group }) => group === 'option')

    expect(firstOption).toBeGreaterThan(0)
    expect(candidates.slice(0, firstOption)
      .every(({ group }) => group === 'command')).toBe(true)
    expect(candidates.slice(firstOption)
      .every(({ group }) => group === 'option')).toBe(true)
    expect(candidates).toContainEqual({
      group: 'option',
      value: '--data-dir',
      label: '-d, --data-dir',
      description: 'data directory',
    })

    expect(completionCandidates(
      cli,
      2,
      ['albaz', 'preview', ''],
    )).toContainEqual({
      group: 'option',
      value: '--port',
      label: '-p, --port',
      description: 'port number',
    })
  })

  it('serves described candidates through the internal protocol', async () => {
    let output = ''
    const cli = createCli({
      writeOutput: text => { output += text },
    })

    await cli.parseAsync([
      'node',
      'albaz',
      '__complete',
      '--',
      '2',
      'albaz',
      'post',
      'e',
    ])

    expect(output).toBe(
      'edit\tcommand\tedit -- edit post content with a text editor\n',
    )
  })

  it('sanitizes descriptions in the candidate protocol', () => {
    expect(formatCompletionCandidates([
      {
        group: 'command',
        value: 'post',
        description: 'inspect\nposts\tlocally',
      },
      {
        group: 'option',
        value: '-p',
        label: '-p, --port',
        description: 'port number',
      },
    ])).toBe([
      'post\tcommand\tpost       -- inspect posts locally',
      '-p\toption\t-p, --port -- port number',
      '',
    ].join('\n'))
  })

  it('prints completion scripts through the public command', async () => {
    let output = ''
    const cli = createCli({
      writeOutput: text => { output += text },
    })

    await cli.parseAsync(['node', 'albaz', 'completion', 'zsh'])

    expect(output).toBe(generateCompletionScript('zsh'))
  })
})
