import { defineConfig } from '@playwright/test';

/** Visual checks against the demo (no database): run `pnpm build` first. */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:3100', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'pnpm exec next start -p 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: false,
    env: { DATABASE_URL: '', VIEWER_PASSWORD: '' },
  },
});
