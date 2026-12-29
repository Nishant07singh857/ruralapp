import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * App Design Playbook gate (2026-12-29, owner-supplied 10 rules).
 * Guards the shared-component fixes so they cannot silently regress:
 * RTL-logical alignment, semantic colour tokens in the Button,
 * spacing scale, flat card variant, keyboard-aware viewport/forms,
 * and the Button loading feedback contract.
 */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}
const tsx = walk(join(process.cwd(), "src"));
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("design playbook", () => {
  it("01 alignment is RTL-logical (no hard text-left/text-right)", () => {
    const bad = tsx.filter((f) => /text-(left|right)\b/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });

  it("02 button colours come from tokens, not hard hex", () => {
    const btn = read("src/components/ui/button.tsx");
    expect(btn).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(read("src/app/globals-base.css")).toContain("--sw-forest-soft:");
  });

  it("04 no arbitrary 18px padding (spacing scale)", () => {
    const bad = tsx.filter((f) => /\bp-\[18px\]/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });

  it("05 flat card variant exists for nested grouping", () => {
    expect(read("src/components/ui/card.tsx")).toContain('flat:');
    expect(read("src/app/globals-base.css")).toContain('[data-variant="flat"]');
  });

  it("09 keyboard-aware viewport + field scroll margin", () => {
    expect(read("src/app/layout.tsx")).toContain('interactiveWidget: "resizes-content"');
    expect(read("src/app/globals-base.css")).toContain("scroll-margin-block:");
  });

  it("10 button loading blocks duplicate submit with aria-busy", () => {
    const btn = read("src/components/ui/button.tsx");
    expect(btn).toContain("disabled || loading");
    expect(btn).toContain("aria-busy={loading || undefined}");
  });
});
