import { defineConfig } from '@playwright/test'

/** The published app with its service worker: updates, opening without internet, and sending after it is closed. Run with `pnpm test:installed`. */
export default defineConfig({
  testDir: './e2e-installed',
  // Its own folder, because a run empties it first and would delete the pictures of the other tests.
  outputDir: './test-results/installed',
  timeout: 60000,
  expect: { timeout: 15000 },
  // Every test starts the same server.
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    // The small headless browser has background sync turned off, so this uses the full one.
    browserName: 'chromium', channel: 'chromium', baseURL: `http://127.0.0.1:${process.env.INSTALLED_PORT || 4199}`, viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce', trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
})
