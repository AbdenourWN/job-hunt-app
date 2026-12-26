import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".next-desktop/**",
    "desktop/node_modules/**",
    "desktop/out/**",
    "desktop/dist/**", "desktop/dist-test/**",
    // Your data: the apply browser's profile holds extensions with their own scripts.
    "data/**",
  ]),
]);

export default eslintConfig;
