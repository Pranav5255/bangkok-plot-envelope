import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/req",
  // Keep artefacts in a subfolder: Playwright empties its outputDir, which would delete test-results/oracle.xml.
  outputDir: "test-results/req-artifacts",
  reporter: [["list"], ["junit", { outputFile: "test-results/req.xml" }]],
  use: { baseURL: process.env.BASE_URL || "http://localhost:4173", trace: "retain-on-failure" },
  webServer: process.env.BASE_URL ? undefined : { command: "npm run build && npx vite preview --port 4173 --strictPort", url: "http://localhost:4173", reuseExistingServer: !!process.env.REUSE_SERVER, timeout: 120_000 },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"] } }],
});
