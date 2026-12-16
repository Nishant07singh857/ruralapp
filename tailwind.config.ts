import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

/**
 * Legacy Tailwind-v3 config — the app builds with Tailwind v4, whose
 * source of truth is the `@theme` tokens in `src/app/globals.css`
 * (Swasth Clevaro palette). This file is kept only so any tool that
 * still reads it sees the same tokens. Do not add new tokens here first.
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
        sw: {
          cream: "var(--sw-cream)",
          mint: "var(--sw-mint)",
          forest: "var(--sw-forest)",
          "forest-deep": "var(--sw-forest-deep)",
          lime: "var(--sw-lime)",
          olive: "var(--sw-olive)",
          ink: "var(--sw-ink)",
          muted: "var(--sw-muted)",
          card: "var(--sw-card)",
          sage: "var(--sw-sage)",
          hairline: "var(--sw-hairline)",
        },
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
        xl: "calc(var(--radius) + 6px)",
        "2xl": "calc(var(--radius) + 12px)",
        "3xl": "calc(var(--radius) + 20px)",
        pill: "999px",
      },
      boxShadow: {
        parcha: "var(--shadow-parcha)",
        lift: "var(--shadow-lift)",
        float: "var(--shadow-float)",
      },
      fontFamily: {
        sans: ["'Swasth Sans'", "system-ui", "'Noto Sans Devanagari'", "sans-serif"],
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
export default config;
