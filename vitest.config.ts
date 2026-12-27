import { defineConfig } from "vitest/config";

// Inline projects inherit the root `test` options (Vitest >= 5); projects
// found through a glob would not. Listing src/ only keeps Vitest away from the
// compiled copies of the tests that `tsc -b` writes to dist/.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    projects: [
      { test: { name: "@mane/shared", root: "packages/shared" } },
      { test: { name: "@mane/core", root: "packages/core" } },
      { test: { name: "@mane/desktop", root: "apps/desktop" } },
      // The style sheet is read by a test: without `css` it would be empty.
      { test: { name: "@mane/ui", root: "apps/ui", css: true } },
    ],
  },
});
