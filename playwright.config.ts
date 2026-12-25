import { defineConfig } from '@playwright/test';

const PORT = 22142;
const ADDRESS = `http://127.0.0.1:${PORT}`;

// The tests in test/e2e use the built page, a real server and the recordings, so they need no key and no network.
export default defineConfig({
  testDir: 'test/e2e',
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: ADDRESS,
    locale: 'en-GB',
    viewport: { width: 1440, height: 900 },
    // Without animation the receipt appears at once. The test of the animation switches it on for itself.
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    // Playwright looks for the exact browser build of its own version, which `npx playwright install chromium`
    // downloads. CHROMIUM_PATH takes any other Chromium that is already on the computer instead.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'npm run build && npm start',
    url: `${ADDRESS}/api/meta`,
    env: { HOST: '127.0.0.1', PORT: String(PORT), AGENT_SOURCE: 'recorded' },
    // An older server could still serve an older page.
    reuseExistingServer: false,
  },
});
