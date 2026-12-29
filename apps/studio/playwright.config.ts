import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://127.0.0.1:5400'

const viewport = (width: number, height: number, touch: boolean) => ({
  ...devices['Desktop Chrome'],
  viewport: { width, height },
  hasTouch: touch,
  isMobile: touch,
  deviceScaleFactor: 1,
})

// The five widths the design is held to (visual-language.md, Accessibility); dark, reduced motion.
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    launchOptions: { args: ['--mute-audio'] },
  },
  projects: [
    { name: 'desktop', use: viewport(1440, 900, false) },
    { name: 'laptop', use: viewport(1280, 800, false), testIgnore: /(team|agents|keyboard)\.spec/ },
    { name: 'tablet', use: viewport(820, 1180, true), testIgnore: /(team|agents|keyboard)\.spec/ },
    { name: 'phone', use: viewport(390, 844, true), testIgnore: /(team|agents)\.spec/ },
    { name: 'small', use: viewport(320, 568, true), testIgnore: /(team|agents|keyboard)\.spec/ },
  ],
  ...(process.env['E2E_BASE_URL']
    ? {}
    : {
        webServer: {
          command: 'yarn db:migrate:local && yarn dev',
          url: `${baseURL}/sign-in`,
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }),
})
