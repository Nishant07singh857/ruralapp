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
      // Radius scale (guide): 4/8/12/16/full, capped at 16.
      borderRadius: {
        sm: "0.5rem",
        md: "0.75rem",
        lg: "1rem",
        xl: "1rem",
        "2xl": "1rem",
        "3xl": "1rem",
        card: "1rem",
        sheet: "1rem",
        pill: "999px",
      },
      // Type scale mirror of @theme in globals-base.css — GOLDEN
      // RATIO 1.618 ladder (68/42/26/16 laptop, 53/32/20 mobile).
      fontSize: {
        "2xs": ["0.75rem", { lineHeight: "1.45" }],
        xs: ["0.875rem", { lineHeight: "1.45" }],
        sm: ["1rem", { lineHeight: "1.5" }],
        base: ["1rem", { lineHeight: "1.55" }],
        lg: ["1.125rem", { lineHeight: "1.5" }],
        xl: ["1.25rem", { lineHeight: "1.3" }],
        "2xl": ["1.625rem", { lineHeight: "1.2" }],
        "3xl": ["2rem", { lineHeight: "1.15" }],
        "4xl": ["2.625rem", { lineHeight: "1.1" }],
        "5xl": ["3.3125rem", { lineHeight: "1.06" }],
        "6xl": ["4.25rem", { lineHeight: "1.04" }],
        "7xl": ["6.875rem", { lineHeight: "0.85" }],
      },
      boxShadow: {
        parcha: "var(--shadow-parcha)",
        lift: "var(--shadow-lift)",
        float: "var(--shadow-float)",
      },
      fontFamily: {
        // One sans everywhere; display is a legacy alias, never serif.
        sans: ["'Swasth Sans'", "system-ui", "'Noto Sans Devanagari'", "sans-serif"],
        display: ["'Swasth Sans'", "system-ui", "'Noto Sans Devanagari'", "sans-serif"],
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
export default config;
