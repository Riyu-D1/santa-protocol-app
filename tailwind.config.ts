import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        red: {
          signal: "var(--red)",
          deep: "var(--red-deep)"
        },
        snow: "var(--snow)",
        paper: "var(--paper)",
        ink: "var(--ink)",
        night: "var(--night)",
        "night-card": "var(--night-card)",
        "night-line": "var(--night-line)",
        grey: {
          DEFAULT: "var(--grey)",
          light: "var(--grey-light)"
        },
        line: "var(--line)",
        ok: "var(--ok)"
      },
      fontFamily: {
        sans: ["var(--font-geist)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
        doto: ["var(--font-doto)", "ui-monospace", "monospace"]
      },
      borderRadius: {
        control: "8px",
        card: "16px",
        bubble: "20px"
      },
      maxWidth: {
        page: "1120px"
      }
    }
  },
  plugins: []
};

export default config;
