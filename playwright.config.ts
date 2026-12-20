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
  // Shared setup script that starts the backend and seeds demo data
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
        headless: process.env.CI ? true : false,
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
        headless: process.env.CI ? true : false,
      },
    },
    // Admin UI (port 5175)
    {
      name: 'Admin',
      use: {
        baseURL: 'http://localhost:5175',
        viewport: { width: 1280, height: 720 },
        headless: process.env.CI ? true : false,
      },
    },
  ],
  
  // Shared test infrastructure
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
});