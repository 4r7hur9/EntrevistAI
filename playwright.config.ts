import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  timeout: 120_000,
  expect: {
    timeout: 5_000
  },
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry"
  },
  webServer: [
    {
      command: "npm run dev --workspace backend",
      url: "http://127.0.0.1:3100/health",
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 120_000,
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: "3100",
        PROFESSION_VALIDATION_PROVIDER_MODE:
          process.env.PROFESSION_VALIDATION_PROVIDER_MODE ||
          (process.env.GEMINI_API_KEY ? "gemini" : "mock")
      }
    },
    {
      command: "npm run dev --workspace frontend -- --host 127.0.0.1 --port 4173",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 120_000,
      env: {
        ...process.env,
        VITE_DEV_PROXY_TARGET: "http://127.0.0.1:3100"
      }
    }
  ],
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"]
      }
    }
  ]
});
