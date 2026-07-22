export interface AdminCliIo {
  writeOutput(text: string): void
  writeError(text: string): void
}

export interface CommandContext {
  dataDir: string
  writeJson(value: unknown): void
}

export const nodeIo: AdminCliIo = {
  writeOutput: text => process.stdout.write(text),
  writeError: text => process.stderr.write(text),
}
