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
const shell = read("src/components/app/app-shell.tsx");
const publicChrome = read("src/app/(public)/public-chrome.tsx");
const topbar = read("src/components/app/layout/topbar.tsx");
const profile = read("src/components/app/patient/profile.tsx");
const voice = read("src/components/app/common/voice-operator.tsx");
const toggles = read("src/components/app/common/top-toggles.tsx");

describe("auth no-overlap", () => {
  // Owner rule 2026-12-16: language selecting option hata do from
  // public header/homepage, auth pages and all panel chrome; it stays
  // only inside Profile/Settings. Default English.
  it("no language selector in public/auth/panel chrome; profile keeps it", () => {
    for (const src of [publicChrome, chrome, topbar, shell, toggles]) {
      expect(src).not.toContain("LanguagePickerButton");
      expect(src).not.toContain("AuthLanguageBar");
      expect(src).not.toContain("FirstLaunchLanguageChooser");
      expect(src).not.toContain("ENABLED_LANGUAGES");
    }
    expect(picker).not.toContain("export function LanguagePickerButton");
    expect(profile).toContain("ENABLED_LANGUAGES");
  });

  it("no toggles on auth screens — clean FemTech header (owner 2026-12-16)", () => {
    expect(chrome).not.toContain("<TopToggles");
    expect(login).not.toContain("<TopToggles");
    expect(register).not.toContain("<TopToggles");
    expect(login).toContain("<AuthHeader />");
    expect(register).toContain("<AuthHeader />");
  });

  it("voice toggle never overflows", () => {
    expect(toggles).toContain("flex-nowrap");
    expect(toggles).not.toContain("<select");
  });

  it("voice mic hidden on auth screens and phones, tablet/laptop only", () => {
    expect(voice).toContain("isAuthScreenEarly) return null");
    expect(voice).toContain("'/login', '/register'");
    expect(voice).toContain("hidden flex-col items-end gap-2 min-[600px]:bottom-6 min-[600px]:flex");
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
