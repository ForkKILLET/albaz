import fs from 'node:fs/promises'
import { builtinModules } from 'node:module'
import path from 'node:path'

import { defineConfig } from 'vite'
import dts from 'unplugin-dts/vite'

import packageJson from './package.json'

const root = import.meta.dirname
const dependencies = Object.keys(packageJson.dependencies)
const external = (id: string) => (
  id.startsWith('node:')
  || builtinModules.includes(id)
  || dependencies.some(dependency => id === dependency || id.startsWith(`${dependency}/`))
)

export default defineConfig({
  build: {
    target: 'node20',
    minify: false,
    sourcemap: true,
    lib: {
      entry: {
        errors: path.resolve(root, 'src/errors.ts'),
        index: path.resolve(root, 'src/index.ts'),
        program: path.resolve(root, 'src/program.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external,
    },
  },
  plugins: [
    dts({
      entryRoot: path.resolve(root, 'src'),
      outDir: path.resolve(root, 'dist'),
      tsconfigPath: path.resolve(root, 'tsconfig.json'),
    }),
    {
      name: 'albaz-admin:executable-bin',
      closeBundle: () => fs.chmod(path.resolve(root, 'dist/index.js'), 0o755),
    },
  ],
})
