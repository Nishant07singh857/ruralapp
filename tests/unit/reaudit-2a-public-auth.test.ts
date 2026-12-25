import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// Independent re-audit 2026-12-24 (6.5/10) — iteration 2A public/auth
// criticals. Source-scan guards so the broken states cannot return.
describe("2A criticals", () => {
  it("large text is opt-in, not the fresh-visitor default", () => {
    const prefs = read("src/lib/offline/display-prefs.ts");
    expect(prefs).toContain("localStorage.getItem(STORAGE_KEY) === '1'");
    const theme = read("src/components/app/theme-provider.tsx");
    expect(theme).toContain("swasth-large-text')==='1'");
  });

  it("skip link and 404 are English-first (English default rule)", () => {
    expect(read("src/app/layout.tsx")).toContain("Skip to main content · मुख्य");
    const nf = read("src/app/not-found.tsx");
    // Round 8: cookie decides — English is the no-choice default,
    // Hindi renders fully only on an explicit Hindi/beta choice.
    expect(nf).toContain("const choice = raw && isEnabledLang(raw) ? raw : 'en'");
    expect(nf).toContain("hindi ? 'यह पेज नहीं मिला' : 'This page was not found'");
  });

  it("error copy never claims the team was notified", () => {
    for (const p of ["src/lib/i18n/en-core.ts", "src/lib/i18n/en.ts", "src/app/error.tsx"]) {
      expect(read(p)).not.toContain("team has been notified");
    }
    expect(read("src/app/error.tsx")).not.toContain("कुछ गलत हुआ");
  });

  it("/pharmacy-register is a real config redirect, not a streamed shell", () => {
    const cfg = read("next.config.ts");
    expect(cfg).toContain('source: "/pharmacy-register"');
    expect(cfg).toContain('destination: "/partner-apply?role=PHARMACY"');
  });

  it("listing fetch is bounded so skeletons resolve to error + retry", () => {
    const dir = read("src/app/(public)/public-directory.tsx");
    expect(dir).toContain("AbortController");
    expect(dir).toContain("controller.abort()");
    expect(dir).toContain("pub.dir.error");
  });

  it("medicines/all degrades gracefully instead of crashing", () => {
    const page = read("src/app/(public)/medicines/all/page.tsx");
    expect(page).toContain("loadFailed");
    expect(page).toContain("catch");
  });

  it("mobile header is two rows with language in the main row", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    expect(chrome).toContain('className="ms-auto shrink-0 xl:hidden');
    expect(chrome).not.toContain("controls compressed into their own row");
  });

  it("hydration: persisted lang/theme rehydrate after mount", () => {
    expect(read("src/store/app-store.ts")).toContain("skipHydration: true");
    expect(read("src/components/app/theme-provider.tsx")).toContain("persist.rehydrate()");
  });

  it("Google option: minimal honest note, never a dead box/button (fix9)", () => {
    const g = read("src/components/app/auth/google-option.tsx");
    expect(g).toContain('aria-busy="true"');
    expect(g).toContain("labels.googleSoonNote");
    expect(g).not.toContain("min-h-[5.25rem]");
    expect(g).not.toContain("border-dashed border-input px-4 py-3");
  });

  it("register City/PIN stack on phones with example placeholders", () => {
    const reg = read("src/components/app/patient-register.tsx");
    expect(reg).toContain("grid-cols-1 gap-3 min-[520px]:grid-cols-2");
    expect(reg).toContain("auth.ph.city");
    expect(reg).toContain("auth.ph.pincode");
  });

  it("Hindi nav labels are translated (Login/Doctor/Lab Test)", () => {
    const hi = read("src/lib/i18n/hi.ts");
    expect(hi).toContain('"pub.nav.login": "लॉगिन"');
    expect(hi).toContain('"pub2.nav.doctors": "डॉक्टर"');
    expect(hi).toContain('"pub2.nav.lab": "लैब टेस्ट"');
  });

  it("no initials avatars on public legal/cross-link/catalogue rows", () => {
    for (const p of [
      "src/app/(public)/legal/[page]/legal-route-client.tsx",
      "src/app/(public)/page-sections-view.tsx",
      "src/app/(public)/catalogue-sections.tsx",
    ]) {
      expect(read(p)).not.toContain("avatarText");
    }
  });
});
