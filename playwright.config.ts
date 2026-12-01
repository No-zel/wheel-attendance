import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
process.env.BROWSER_SCHEMA ??= `wheel_browser_${randomUUID().replaceAll('-', '')}`;
const production = process.env.PLAYWRIGHT_PRODUCTION === 'true';
const baseURL = production ? 'http://localhost:3100' : 'http://localhost:5174';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  outputDir: '.local/playwright',
  globalTeardown: './tests/browser/teardown.ts',
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    headless: true,
    viewport: { width: 1440, height: 1080 },
  },
  webServer: {
    command: 'npm run build -w @wheel/shared && npx tsx apps/server/tests/browser-server.ts',
    url: baseURL,
    env: { BROWSER_SCHEMA: process.env.BROWSER_SCHEMA },
    reuseExistingServer: false,
    timeout: 60000,
  },
});
