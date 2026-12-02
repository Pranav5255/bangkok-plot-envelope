import { defineConfig } from "vitest/config";
// BASE_PATH is "/<repo>/" on GitHub Pages, "/" elsewhere.
export default defineConfig({
  base: process.env.BASE_PATH || "/",
  test: { include: ["tests/oracle/**/*.test.ts", "src/**/*.test.ts"] },
});
