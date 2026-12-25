import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { dict as en } from "@/lib/i18n/en";
import { dict as enCore } from "@/lib/i18n/en-core";
import { dict as legalEn } from "@/lib/i18n/legal-en";

// Audit D-3/D-4 guard: three t() keys (common.edit, fix3.videoNewTab,
// fix3.structuredRx) existed in NO pack and rendered as raw key strings
// forever, and the patreg incident showed a namespace used on auth
// surfaces can silently fall out of the statically-seeded en-core pack.
// Pack-parity tests cannot see either class — only a call-site scan can.
//
// 1. Every static t('…') key anywhere in src must exist in the full en
//    dictionary (en is the key universe; hi parity is guarded elsewhere).
// 2. Every static t('…') key on public/auth/core surfaces — the screens
//    that render before the full pack lazy-loads — must exist in en-core
//    (or, for the legal dialog, in its own seeded legal-en subset:
//    legal copy ships in that lazy chunk, not every first load).
//    A new namespace there means: add its prefix to EN_CORE_PREFIXES in
//    scripts/compact-i18n.mjs and regenerate (`bun run i18n:compact`).
// 3. Dynamic t(`prefix.${x}`) keys: the static prefix must match at
//    least one en key, so a typo'd namespace cannot ship raw.
//
// Known limits (by design, to stay false-positive-free): keys passed
// through variables/arrays (t(labelKey)) and the exact dynamic suffixes
// are not statically knowable; comments are stripped so doc examples
// like t('coupons.saveFailed') in friendly-error.ts do not flag.

const root = path.resolve(__dirname, "../..");
const SRC = path.join(root, "src");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

/** Drop block comments and full-line // comments (doc examples). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");
}

const STATIC_KEY = /\b(?:t|serverT)\(\s*(['"])((?:(?!\1).)+)\1/g;
const DYNAMIC_PREFIX = /\b(?:t|serverT)\(\s*`([^`$]*)\$\{/g;

// Surfaces that render from the statically-seeded en-core pack, before
// loadFullEnglish()/the Hindi pack lands: public site, auth screens and
// the shared chrome they mount (legal dialog, language menu).
const CORE_SURFACE_PREFIXES = [
  "src/app/(public)/",
  "src/app/login/",
  "src/app/register/",
  "src/app/forgot-password/",
  "src/app/reset-password/",
  "src/app/pharmacy-register/",
  "src/app/partner-apply/",
  "src/components/app/auth/",
];
const CORE_SURFACE_FILES = new Set([
  "src/components/app/common/legal.tsx",
  "src/components/app/common/language-menu.tsx",
  "src/components/app/common/html-lang-sync.tsx",
  "src/app/layout.tsx",
  "src/app/not-found.tsx",
]);

interface CallSite {
  key: string;
  file: string;
}

function collectCallSites(): { statics: CallSite[]; dynamics: CallSite[] } {
  const statics: CallSite[] = [];
  const dynamics: CallSite[] = [];
  for (const abs of walk(SRC)) {
    const file = path.relative(root, abs).split(path.sep).join("/");
    if (file.startsWith("src/lib/i18n/")) continue; // the dictionaries
    const source = stripComments(readFileSync(abs, "utf8"));
    for (const m of source.matchAll(STATIC_KEY)) statics.push({ key: m[2], file });
    for (const m of source.matchAll(DYNAMIC_PREFIX)) {
      if (m[1]) dynamics.push({ key: m[1], file });
    }
  }
  return { statics, dynamics };
}

function missingFrom(sites: CallSite[], dict: Record<string, string>): string[] {
  return sites
    .filter((s) => !(s.key in dict))
    .map((s) => `${s.key} (${s.file})`)
    .sort();
}

const { statics, dynamics } = collectCallSites();
const coreSurfaceSites = statics.filter(
  (s) =>
    CORE_SURFACE_FILES.has(s.file) ||
    CORE_SURFACE_PREFIXES.some((p) => s.file.startsWith(p)),
);

describe("i18n call-site scan (audit D-3/D-4 raw-key guard)", () => {
  it("scan is not vacuous: it really sees the call sites", () => {
    expect(statics.length).toBeGreaterThan(1000);
    expect(coreSurfaceSites.length).toBeGreaterThan(100);
    expect(dynamics.length).toBeGreaterThan(50);
  });

  it("every static t('…') key exists in the en dictionary", () => {
    expect(missingFrom(statics, en)).toEqual([]);
  });

  it("public/auth/core surface keys exist in en-core (patreg guard)", () => {
    expect(missingFrom(coreSurfaceSites, { ...enCore, ...legalEn })).toEqual([]);
    // …but legal keys may only come from the dialog's own subset:
    // no other core surface may depend on legal-en being seeded.
    const nonLegalSites = coreSurfaceSites.filter(
      (s) => s.file !== "src/components/app/common/legal.tsx",
    );
    expect(missingFrom(nonLegalSites, enCore)).toEqual([]);
  });

  it("dynamic t(`prefix.${…}`) prefixes match real en keys", () => {
    const enKeys = Object.keys(en);
    const bad = dynamics
      .filter((d) => !enKeys.some((k) => k.startsWith(d.key)))
      .map((d) => `${d.key}… (${d.file})`)
      .sort();
    expect(bad).toEqual([]);
  });

  it("the guard genuinely catches a removed key (mutation self-check)", () => {
    const shrunk = { ...en };
    delete shrunk["common.edit"];
    expect(missingFrom(statics, shrunk)).toContain(
      "common.edit (src/components/app/lab/tests.tsx)",
    );
    const shrunkCore = { ...enCore };
    const surfaceKey = coreSurfaceSites[0].key;
    delete shrunkCore[surfaceKey];
    expect(missingFrom(coreSurfaceSites, shrunkCore).length).toBeGreaterThan(0);
  });
});
