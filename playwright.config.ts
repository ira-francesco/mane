import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "apps/desktop/e2e",
  // Each test starts its own app: one at a time.
  workers: 1,
});
