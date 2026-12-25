// `any` ratchet (audit B-C2): ~989 explicit-any occurrences in src/
// and eslint has no-explicit-any off, so nothing stops growth. This
// test pins the count at its 2026-12-23 measured baseline: it may
// only go DOWN. When you remove `any`s, lower ANY_CEILING to the new
// count in the same commit. Raising it needs a documented reason in
// the commit message — same rule as the bundle budgets.
//
// Counting method (keep in sync with the baseline): regex matches of
// `: any`, `as any`, `any[]`, `<any>`, `Array<any>` over src/**/*.{ts,tsx},
// comments and strings included — crude but stable and grep-verifiable:
//   grep -rEo '(: any\b|as any\b|any\[\]|<any>|Array<any>)' src \
//     --include='*.ts' --include='*.tsx' | wc -l
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 974 at first measure; 989 after concurrent P1 batches landed in the
// same tree — parent must re-baseline once all batches are integrated,
// then this number only moves down.
const ANY_CEILING = 894; // 2026-12-25 panel round: catch-any cleanup
const ANY_RE = /(: any\b|as any\b|any\[\]|<any>|Array<any>)/g;

function countAny(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += countAny(path);
    else if (/\.tsx?$/.test(entry.name)) {
      total += readFileSync(path, "utf8").match(ANY_RE)?.length ?? 0;
    }
  }
  return total;
}

describe("explicit-any ratchet (audit B-C2)", () => {
  it(`src/ explicit-any count stays at or below ${ANY_CEILING}`, () => {
    const count = countAny(join(process.cwd(), "src"));
    expect(
      count,
      `explicit-any count grew to ${count} (ceiling ${ANY_CEILING}). ` +
        "Type the new code instead of adding `any`; if a raise is truly " +
        "unavoidable, document why in the commit and raise ANY_CEILING.",
    ).toBeLessThanOrEqual(ANY_CEILING);
  });
});
