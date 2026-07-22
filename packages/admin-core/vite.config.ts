import path from 'node:path'

import { defineConfig } from 'vite'
import dts from 'unplugin-dts/vite'

import packageJson from './package.json'

const root = import.meta.dirname
const dependencies = Object.keys(packageJson.dependencies)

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
    rollupOptions: {
      external: id => id.startsWith('node:') || dependencies.some(
        dependency => id === dependency || id.startsWith(`${dependency}/`),
      ),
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
