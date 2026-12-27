import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "apps/desktop/e2e",
  // Each test starts its own app: one at a time.
  workers: 1,
  projects: [
    // The app run from the source code, with a fake model.
    { name: "app", testMatch: "app.spec.ts" },
    // The app made by `npm run package`.
    { name: "package", testMatch: "package.spec.ts" },
  ],
});
