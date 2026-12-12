import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        red: {
          signal: "#C8102E",
          deep: "#8E0B20"
        },
        snow: "#FFFFFF",
        paper: "#F4F2EF",
        ink: "#111111",
        night: "#0A0A0A",
        "night-card": "#161616",
        "night-line": "#2A2A2A",
        line: "#E4E1DD",
        ok: "#1F7A4D"
      }
    }
  },
  plugins: []
};

export default config;
