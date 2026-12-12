import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "live.smoke.spec.ts",
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3000",
    ...devices["Desktop Chrome"]
  },
  webServer: {
    command: "pnpm start --port 3000",
    url: "http://127.0.0.1:3000/live/MOCK",
    reuseExistingServer: true,
    timeout: 120000
  }
});
