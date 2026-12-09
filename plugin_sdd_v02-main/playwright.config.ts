import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  outputDir: join(tmpdir(), 'plugin-sdd-v02-playwright'),
  testDir: './tests/playwright',
  preserveOutput: 'never',
  workers: 1,
  use: {
    screenshot: 'off',
    trace: 'off',
    video: 'off',
  },
});