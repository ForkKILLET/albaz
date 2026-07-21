import { defineConfig } from 'vitest/config'

const sourceClientConditions = [
  '@albaz/source',
  'module',
  'browser',
  'development|production',
]
const sourceServerConditions = [
  '@albaz/source',
  'module',
  'node',
  'development|production',
]

export default defineConfig({
  resolve: {
    conditions: sourceClientConditions,
  },
  ssr: {
    resolve: {
      conditions: sourceServerConditions,
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
  },
})
