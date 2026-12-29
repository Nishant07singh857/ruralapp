import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * One focus ring only (2026-12-29, owner saw a double box on the
 * live search bar): the global input outline must not redraw inside
 * outline-none fields, which carry their own ring or sit in a
 * focus-within search shell.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals-base.css"), "utf8");

describe("search focus ring", () => {
  it("outline-none fields get no second global outline", () => {
    expect(css).toMatch(/input\.outline-none:focus-visible[\s\S]*?outline:\s*none/);
  });
  it("plain fields keep the global focus outline", () => {
    expect(css).toMatch(/input:focus-visible[^}]*outline:\s*3px solid var\(--ring\)/);
  });
});
