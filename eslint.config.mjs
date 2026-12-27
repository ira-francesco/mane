// @ts-check
import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier/flat";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "**/.angular/", "coverage/", "prova/"]),
  {
    files: ["**/*.{js,mjs,ts,cts}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: {
          // Root config files are not part of any package tsconfig.
          allowDefaultProject: [
            "eslint.config.mjs",
            "vitest.config.ts",
            "playwright.config.ts",
            "scripts/dev.mjs",
            "scripts/record-session.mjs",
            "apps/desktop/e2e/*.ts",
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // A .cts file imports with `import x = require()`: it is still an import.
  {
    files: ["**/*.cts"],
    rules: {
      "@typescript-eslint/no-require-imports": [
        "error",
        { allowAsImport: true },
      ],
    },
  },
  // Plain Node script: these globals exist at run time.
  {
    files: ["scripts/**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        fetch: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        // The code that runs in the window.
        globalThis: "readonly",
      },
    },
  },
  // Must come last: turns off rules that conflict with Prettier.
  eslintConfigPrettier,
);
