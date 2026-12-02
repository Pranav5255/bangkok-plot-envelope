import { defineConfig, devices } from "@playwright/test";
// PORT lets parallel build lanes run browser tests at the same time without colliding (default 4173).
const PORT = Number(process.env.PORT || 4173);
export default defineConfig({
  testDir: "tests/req",
  // 3D on SwiftShader is CPU-bound; parallel lanes ran 16 headless browsers on 10 cores (load ~20) and timing tests
  // flaked. Two workers per run keeps the machine responsive. Override with PW_WORKERS.
  workers: Number(process.env.PW_WORKERS || 2),
  // Keep artefacts in a subfolder: Playwright empties its outputDir, which would delete test-results/oracle.xml.
  outputDir: "test-results/req-artifacts",
  reporter: [["list"], ["junit", { outputFile: "test-results/req.xml" }]],
  use: { baseURL: process.env.BASE_URL || `http://localhost:${PORT}`, trace: "retain-on-failure" },
  webServer: process.env.BASE_URL ? undefined : { command: `npm run build && npx vite preview --port ${PORT} --strictPort`, url: `http://localhost:${PORT}`, reuseExistingServer: !!process.env.REUSE_SERVER, timeout: 120_000 },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"] } }],
});
