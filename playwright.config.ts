import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  // The e2e specs run against an already-running dev stack (`npm run dev:all`)
  // so the broken global setup/teardown scripts are intentionally not used.
  // globalSetup: './e2e/global-setup.ts',

  // The three apps (customer, driver, admin) served on different ports
  // Use grep/ignore to run specific app flows
  grep: process.env.E2E_GREP,

  // Configure your projects differently
  projects: [
    // Customer app (port 5173)
    {
      name: 'Customer',
      use: {
        baseURL: 'http://localhost:5173',
        viewport: { width: 1280, height: 720 },
        headless: true,
        // Intercept API calls to use mock providers
        // route: '**/api/v1/**',
      },
    },
    // Driver app (port 5174)
    {
      name: 'Driver',
      use: {
        baseURL: 'http://localhost:5174',
        viewport: { width: 1280, height: 720 },
        headless: true,
      },
    },
    // Admin UI (port 5175)
    {
      name: 'Admin',
      use: {
        baseURL: 'http://localhost:5175',
        viewport: { width: 1280, height: 720 },
        headless: true,
      },
    },
  ],
  
});