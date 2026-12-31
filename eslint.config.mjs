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
    "public/pdf.worker.min.mjs",
    "public/tesseract/**",
    "scripts/__g665_static/**",
    "scripts/g665-harness/**",
    "scripts/verify-g665-redaction-processor.mjs",
    "scripts/__debug_upload.mjs",
  ]),
]);

export default eslintConfig;
