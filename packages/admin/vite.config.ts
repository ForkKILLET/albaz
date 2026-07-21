import path from 'node:path'

import { defineConfig } from 'vite'
import dts from 'unplugin-dts/vite'

const root = import.meta.dirname

export default defineConfig({
  build: {
    target: 'node20',
    minify: false,
    sourcemap: true,
    lib: {
      entry: path.resolve(root, 'src/index.ts'),
      formats: ['es'],
      fileName: 'index',
    },
  },
  plugins: [
    dts({
      entryRoot: path.resolve(root, 'src'),
      outDir: path.resolve(root, 'dist'),
      tsconfigPath: path.resolve(root, 'tsconfig.json'),
    }),
  ],
})
