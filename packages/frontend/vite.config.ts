import { defaultClientConditions, defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { typstNotices } from '@albaz/frontend-shared/vite-typst'

export default defineConfig({
  base: './',
  worker: { format: 'es' },

  resolve: {
    conditions: ['@albaz/source', ...defaultClientConditions],
  },

  plugins: [
    vue(),
    typstNotices(),
  ],
})
