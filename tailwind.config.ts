import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

/**
 * Legacy Tailwind-v3 config — the app builds with Tailwind v4, whose
 * source of truth is the `@theme` tokens in `src/app/globals.css`
 * (Swasth Aangan, docs/DESIGN_SYSTEM.md). This file is kept only so any
 * tool that still reads it sees the same tokens instead of the old
 * broken `hsl(var(--…))` values. Do not add new tokens here first.
 */
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        card: { DEFAULT: "var(--card)", foreground: "var(--card-foreground)" },
        popover: { DEFAULT: "var(--popover)", foreground: "var(--popover-foreground)" },
        primary: { DEFAULT: "var(--primary)", foreground: "var(--primary-foreground)" },
        secondary: { DEFAULT: "var(--secondary)", foreground: "var(--secondary-foreground)" },
        muted: { DEFAULT: "var(--muted)", foreground: "var(--muted-foreground)" },
        accent: { DEFAULT: "var(--accent)", foreground: "var(--accent-foreground)" },
        destructive: { DEFAULT: "var(--destructive)", foreground: "var(--destructive-foreground)" },
        border: "var(--border)",
        input: "var(--input)",
        ring: "var(--ring)",
        neem: "var(--neem)",
        "neem-deep": "var(--neem-deep)",
        haldi: "var(--haldi)",
        "haldi-ink": "var(--haldi-ink)",
        mitti: "var(--mitti)",
        raat: "var(--raat)",
        parcha: "var(--parcha)",
        rekha: "var(--rekha)",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 6px)",
      },
      boxShadow: {
        parcha: "var(--shadow-parcha)",
        lift: "var(--shadow-lift)",
      },
      fontFamily: {
        sans: ["'Swasth Sans'", "system-ui", "'Noto Sans Devanagari'", "sans-serif"],
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
export default config;
