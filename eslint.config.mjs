import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Catalogue images are already resized WebP variants served by /media/img (or private, access-checked);
    // next/image would re-optimise them and can't render a missing image, so plain <img> is deliberate.
    rules: { "@next/next/no-img-element": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "preview/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
