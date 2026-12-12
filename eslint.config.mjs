import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "qa/**", "next-env.d.ts", "tests/e2e/.output/**", "scripts/models/**", "public/draco/**"]
  },
  ...nextCoreWebVitals,
  ...nextTypescript
];

export default config;
