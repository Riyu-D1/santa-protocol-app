import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { e2eAdminToken, e2eJoinNumber } from "./fixture-env";

const here = path.dirname(fileURLToPath(import.meta.url));
// E2E_PORT lets a shared machine avoid a busy port 3000.
const port = Number(process.env.E2E_PORT ?? 3000);
// /admin/session redirects to localhost, and the session cookie is host-only.
// The browser has to use the same host or the cookie is dropped.
const baseURL = `http://localhost:${port}`;

function serverEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  for (const name of [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DATABASE_URL",
    "NEXT_PUBLIC_APP_URL",
    "LINQ_API_KEY",
    "LINQ_WEBHOOK_SECRET",
    "AI_API_KEY",
    "ADMIN_TOKEN",
    "CRON_SECRET"
  ]) {
    delete env[name];
  }
  env.DATABASE_CLIENT = "fake";
  env.E2E_SEED_PUBLIC_GAME = "true";
  env.DEMO_MODE = "true";
  env.ADMIN_TOKEN = e2eAdminToken;
  env.NEXT_PUBLIC_JOIN_NUMBER = e2eJoinNumber;
  env.HANDLE_HASH_SALT = "e2e-only-handle-salt";
  env.VIEWER_TOKEN_SALT = "e2e-only-viewer-salt";
  return env;
}

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  outputDir: path.join(here, ".output"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["json", { outputFile: path.join(here, ".output", "results.json") }]],
  use: {
    baseURL,
    trace: "retain-on-failure"
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 }
      }
    },
    {
      name: "mobile",
      use: {
        ...devices["iPhone 15"],
        browserName: "chromium",
        viewport: { width: 390, height: 844 }
      }
    }
  ],
  webServer: {
    command: `pnpm exec next build && pnpm exec next start --hostname localhost --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 300_000,
    env: serverEnv()
  }
});
