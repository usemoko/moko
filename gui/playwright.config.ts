import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:1422'

export default defineConfig({
  testDir: './test/browser',
  outputDir: '../.vp/playwright',
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: 'pnpm exec vp dev --host 127.0.0.1 --port 1422 --strictPort',
    url: baseURL,
  },
})
