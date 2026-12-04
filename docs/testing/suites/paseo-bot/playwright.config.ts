import { defineConfig, devices } from "@playwright/test";

// Runs against the isolated E2E daemons only; see
// .claude/skills/runtime-e2e-test/references/project-runtime.md and scripts/e2e-daemons.sh.
export default defineConfig({
  testDir: "./tests",
  timeout: 480_000,
  workers: 1,
  reporter: [["list"], ["junit", { outputFile: "test-results/junit.xml" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:6801",
    trace: "on",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
