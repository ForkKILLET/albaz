import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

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

  it('completes visible root and nested commands from the Commander tree', async () => {
    const cli = createCli()

    expect(await completionCandidates(cli, 1, ['albaz', 'po'])).toEqual([{
      group: 'command',
      value: 'post',
      description: 'inspect and mutate posts',
    }])
    expect(await completionCandidates(cli, 2, ['albaz', 'post', 'e']))
      .toEqual([{
        group: 'command',
        value: 'edit',
        description: 'edit post content with a text editor',
      }])
    expect((await completionCandidates(cli, 1, ['albaz', ''])).map(({ value }) => value))
      .toContain('completion')
    expect((await completionCandidates(cli, 1, ['albaz', ''])).map(({ value }) => value))
      .not.toContain('__complete')
  })

  it('completes declared option choices', async () => {
    const cli = createCli()

    expect(await completionCandidates(
      cli,
      2,
      ['albaz', 'completion', ''],
    )).toEqual([
      { group: 'value', value: 'bash' },
      { group: 'value', value: 'zsh' },
    ])
    expect(await completionCandidates(
      cli,
      3,
      ['albaz', 'dev', '--data-mode', ''],
    )).toEqual([
      { group: 'value', value: 'static' },
      { group: 'value', value: 'direct' },
      { group: 'value', value: 'proxy' },
    ])
    expect(await completionCandidates(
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

  it('places merged options after commands for an empty word', async () => {
    const cli = createCli()
    const candidates = await completionCandidates(cli, 1, ['albaz', ''])
    const firstOption = candidates.findIndex(({ group }) => group === 'option')

    expect(firstOption).toBeGreaterThan(0)
    expect(candidates.slice(0, firstOption)
      .every(({ group }) => group === 'command')).toBe(true)
    expect(candidates.slice(firstOption)
      .every(({ group }) => group === 'option')).toBe(true)
    expect(candidates).toContainEqual({
      group: 'option',
      value: '--data-dir',
      label: '-D, --data-dir',
      description: 'data directory',
    })

    expect(await completionCandidates(cli, 2, ['albaz', 'post', '-d'])).toContainEqual({
      group: 'option',
      value: '-d',
      label: '-d, --deployed',
      description: 'compare with the deployed data',
    })

    expect(await completionCandidates(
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

  it('completes comma-separated post list fields', async () => {
    let output = ''
    const cli = createCli({
      writeOutput: text => { output += text },
    })

    await cli.parseAsync([
      'node',
      'albaz',
      '__complete',
      '--',
      '3',
      'albaz',
      'post',
      '--fields',
      'title,su',
    ])

    expect(output).toBe(
      'title,summary\tvalue\ttitle,summary -- post summary\n',
    )
  })

  it('completes post get fields', async () => {
    let output = ''
    const cli = createCli({
      writeOutput: text => { output += text },
    })

    await cli.parseAsync([
      'node',
      'albaz',
      '__complete',
      '--',
      '5',
      'albaz',
      'post',
      'get',
      'hello',
      '--fields',
      'su',
    ])

    expect(output).toBe(
      'summary\tvalue\tsummary -- post summary\n',
    )
  })

  it('completes post selectors by route path with titles', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albaz-completion-'))
    let output = ''

    try {
      await fs.mkdir(path.join(dataDir, '@albaz'))
      await fs.writeFile(
        path.join(dataDir, '@albaz/index.json'),
        `${JSON.stringify({
          version: 1,
          blog: { title: 'Completion Test' },
          posts: [{
            id: 'post-id',
            route: { path: 'life/hello-world.md' },
            title: 'Hello World',
            summary: '',
            createdAt: '2026-07-28T00:00:00.000Z',
            updatedAt: '2026-07-28T00:00:00.000Z',
            tags: [],
            content: {
              path: 'content/hello-world.md',
              mediaType: 'text/markdown',
            },
          }],
        })}\n`,
      )
      const cli = createCli({
        writeOutput: text => { output += text },
      })

      await cli.parseAsync([
        'node',
        'albaz',
        '__complete',
        '--',
        '5',
        'albaz',
        '--data-dir',
        dataDir,
        'post',
        'edit',
        'li',
      ])

      expect(output).toBe(
        'life/hello-world.md\tvalue\tlife/hello-world.md -- Hello World\n',
      )
    }
    finally {
      await fs.rm(dataDir, { recursive: true, force: true })
    }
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
