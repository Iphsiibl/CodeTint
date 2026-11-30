import { defineConfig, devices } from '@playwright/test'

/**
 * The end-to-end suite runs against the built site, not the dev server, so
 * that the asset layout the build produces is what gets tested.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    // Never reuse a server that is already listening: it may be serving the
    // build of an earlier commit, and a green run against it proves nothing.
    // `npm run e2e:fresh` frees the port first.
    reuseExistingServer: false,
    timeout: 240_000,
  },
})
