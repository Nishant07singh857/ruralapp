import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";

/**
 * Login/register premium rebuild — no-overlap regression gate
 * (live bugs 2026-12-13: duplicate language pill over the voice
 * toggle; floating mic over the Listen-guide button).
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const login = read("src/components/app/login.tsx");
const register = read("src/components/app/register-request.tsx");
const chrome = read("src/components/app/auth/auth-chrome.tsx");
const picker = read("src/components/app/layout/language-picker.tsx");
const voice = read("src/components/app/common/voice-operator.tsx");
const toggles = read("src/components/app/common/top-toggles.tsx");

describe("auth no-overlap", () => {
  it("floating language pill is suppressed where AuthHeader owns toggles", () => {
    expect(picker).toContain("pathname === '/login' || pathname === '/register'");
  });

  it("exactly one TopToggles per auth screen (via shared AuthHeader)", () => {
    expect(chrome.match(/<TopToggles/g)).toHaveLength(1);
    expect(login).not.toContain("<TopToggles");
    expect(register).not.toContain("<TopToggles");
    expect(login).toContain("<AuthHeader />");
    expect(register).toContain("<AuthHeader />");
  });

  it("toggles never overflow and the language select is width-capped", () => {
    expect(toggles).toContain("flex-nowrap");
    expect(toggles).toContain("max-w-[5.75rem]");
  });

  it("voice mic docks low on auth screens, raised only with bottom nav", () => {
    expect(voice).toContain("isAuthScreen ? 'bottom-[calc(1rem+env(safe-area-inset-bottom))] min-[600px]:bottom-6'");
    expect(voice).toContain("'/login', '/register'");
  });

  it("card/form first on mobile + bottom clearance for the mic FAB", () => {
    for (const src of [login, register]) {
      expect(src).toContain("auth-card order-1");
      expect(src).toContain("pb-36");
      expect(src).toContain("lg:order-2");
    }
  });

  // Superseded 2026-12-13 (WAVE C Phase 2): the owner-chosen FemTech/
  // Lunara auth reference ("jaishe usme hai bilkul vaishe") replaces the
  // premium-v4 canopy/serif identity on auth screens — pastel gradient
  // (AUTH_GRADIENT in auth-chrome) + translucent glass card + centred
  // wordmark/headline (AuthCardHead). Pin the new identity instead.
  it("FemTech identity on both screens", () => {
    for (const src of [login, register]) {
      expect(src).toContain("femtech-auth");
      expect(src).toContain("auth-glass");
      expect(src).toContain("AUTH_GRADIENT");
      expect(src).toContain("<AuthCardHead");
    }
    expect(chrome).toContain("AUTH_GRADIENT");
  });

  it("voice guidance present on both screens", () => {
    expect(login).toContain("auth.voiceHint");
    expect(register).toContain("auth.voiceHint");
    expect(register).toContain("reg.listenGuide");
    expect(register).toContain("speak(t('reg.guide'), lang)");
  });

  it("new auth i18n keys exist in en + hi (parity, no raw keys)", () => {
    for (const k of ["auth.mode.code", "auth.mode.password", "auth.voiceHint", "reg.listenGuide", "reg.guide"]) {
      expect(en[k], `en ${k}`).toBeTruthy();
      expect(hi[k], `hi ${k}`).toBeTruthy();
    }
  });
});
