import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    // Unit tests must never need a DB, network, or real keys.
    coverage: {
      // Audit B-C4: coverage was unmeasured (no config at all).
      // NOTE: the v8 provider package (@vitest/coverage-v8) is NOT
      // yet in devDependencies — adding it changes the lockfile, so
      // it needs an explicit owner/parent decision. Until then
      // `bun run test:coverage` fails loudly asking for the provider
      // instead of silently reporting nothing; plain `bun run test`
      // is unaffected. Once installed, record the first measured
      // baseline here and only then set thresholds (ratchet, same
      // rule as bundle/any budgets) — no invented percentages.
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.d.ts",
        // Generated i18n dictionaries: data, not logic (audit B-C5).
        "src/lib/i18n/**",
      ],
    },
  },
});
