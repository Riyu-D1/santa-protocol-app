import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "qa/**", "next-env.d.ts", "tests/e2e/.output/**", "scripts/models/**", "public/draco/**"]
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/messaging/adapters/**", "**/lib/messaging/adapters/**", "**/messaging/adapters/**"],
              message: "Use the provider-neutral lib/messaging interface; concrete adapters are wiring details."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["lib/messaging/**/*.{ts,tsx,mts,cts}"],
    rules: {
      "no-restricted-imports": "off"
    }
  }
];

export default config;
