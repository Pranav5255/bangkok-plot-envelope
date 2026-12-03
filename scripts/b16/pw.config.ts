import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: ".", testMatch: "check.spec.ts", timeout: 90000, reporter: "list" });
