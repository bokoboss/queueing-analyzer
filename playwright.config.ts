import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
const baseURL = 'http://127.0.0.1:4173/queueing-analyzer/'
const profiles = [
  [1920, 1080],
  [1440, 900],
  [1366, 768],
  [390, 844],
]
const browsers = join(process.env.USERPROFILE ?? '', 'AppData/Local/ms-playwright')
if (process.platform === 'win32' && existsSync(browsers)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= browsers
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90000,
  expect: { timeout: 12000 },
  workers: 2,
  use: {
    baseURL,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 14000,
  },
  projects: profiles.map(([width, height]) => ({
    name: 'chromium-' + width,
    use: { browserName: 'chromium', viewport: { width, height }, deviceScaleFactor: 1 },
  })),
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 30000,
  },
})
