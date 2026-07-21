import { defaultClientConditions, defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',

  resolve: {
    conditions: ['@albaz/source', ...defaultClientConditions],
  },

  plugins: [
    vue(),
  ],
})
