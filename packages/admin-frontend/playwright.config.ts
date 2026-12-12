import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    browserName: 'chromium',
    locale: 'en-US',
    launchOptions: {
      executablePath: process.env.ALBAZ_CHROMIUM_PATH,
    },
    viewport: { width: 1360, height: 900 },
  },
})
