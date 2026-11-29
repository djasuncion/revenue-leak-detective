import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:4208', channel: process.env.PW_CHANNEL },
  webServer: { command: 'node scripts/serve-out.ts', url: 'http://127.0.0.1:4208', reuseExistingServer: false },
});
