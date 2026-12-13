import pc from 'picocolors'

export interface AdminCliIo {
  writeOutput(text: string): void
  writeError(text: string): void
  color?: boolean
  isTTY?: boolean
}

export interface CommandContext {
  dataDir: string
  draftDirectory?: string
  json: boolean
  color: boolean
  isTTY: boolean
  shouldCommit?: () => boolean | Promise<boolean>
  commitMessage?: string
  writeText(text: string): void
  writeError(text: string): void
  write(value: unknown, humanReadable: string): void
}

export const nodeIo: AdminCliIo = {
  writeOutput: text => process.stdout.write(text),
  writeError: text => process.stderr.write(text),
  color: pc.isColorSupported,
  isTTY: process.stdout.isTTY ?? false,
}
