import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        neonGreen: "var(--neon-green)",
      },
      fontFamily: {
        mono: ['"Share Tech Mono"', '"JetBrains Mono"', "monospace"],
      },
    },
  },
  plugins: [],
} satisfies Config;
