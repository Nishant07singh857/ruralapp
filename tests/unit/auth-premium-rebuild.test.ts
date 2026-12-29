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
  // Language selector = LanguageMenu pill in public/auth/panel
  // chrome (restored audit P0; default English always, owner rule
  // 2026-12-24). The old duplicate picker components stay banned.
  it("no duplicate language picker components; profile keeps its tiles", () => {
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

  it("dead TopToggles component stays deleted; hook only (2B)", () => {
    expect(toggles).not.toContain("export function TopToggles");
    expect(toggles).toContain("export function useVoiceOperation");
    expect(toggles).not.toContain("<select");
  });

  it("voice mic hidden on auth screens and phones, tablet/laptop only", () => {
    expect(voice).toContain("isAuthScreenEarly) return null");
    expect(voice).toContain("'/login', '/register'");
    expect(voice).toContain("hidden flex-col items-end gap-2 min-[600px]:bottom-6 min-[600px]:flex");
  });

  it("card/form first on mobile + bottom clearance for the mic FAB", () => {
    for (const src of [login, register]) {
      expect(src).toContain("order-1");
      expect(src).toMatch(/authCard(Wide)?Cls/);
      expect(src).toContain("lg:order-2");
    }
  });

  // Superseded 2026-12-13 (WAVE C Phase 2): the owner-chosen FemTech/
  // Lunara auth reference ("jaishe usme hai bilkul vaishe") replaces the
  // premium-v4 canopy/serif identity on auth screens — pastel gradient
  // (AUTH_GRADIENT in auth-chrome) + translucent glass card + centred
  // wordmark/headline (AuthCardHead). Pin the new identity instead.
  it("flat premium identity on both screens", () => {
    for (const src of [login, register]) {
      expect(src).toContain("authPageCls");
      expect(src).toMatch(/authCard(Wide)?Cls/);
      expect(src).toContain("<AuthCardHead");
    }
    // Panel audit 2026-12-24: pastel gradient/circles = AI tell.
    // Flat solid background + solid card, no gradient, no blur.
    // Playbook panel round: exact-duplicate hex -> token var (same colour).
    expect(chrome).toContain("bg-[var(--sw-cream)]");
    expect(chrome).not.toContain("linear-gradient");
    expect(chrome).not.toContain("backdrop-blur");
  });

  // Owner rule 2026-12-21: form bus form — no mic hint line, no
  // partner block on login; how-to-register sits in a small help
  // option on the partner form, listen guide inside it.
  it("clean form: no voice hint / partner block, help option instead", () => {
    expect(login).not.toContain("auth.voiceHint");
    expect(login).not.toContain("login.register.t");
    expect(register).not.toContain("auth.voiceHint");
    expect(register).not.toContain("reg.have");
    expect(register).toContain("reg.howTo");
    expect(register).toContain("reg.listenGuide");
    expect(register).toContain("speak(t('reg.guide'), lang)");
  });

  it("new auth i18n keys exist in en + hi (parity, no raw keys)", () => {
    for (const k of ["auth.mode.code", "auth.mode.password", "reg.howTo", "reg.listenGuide", "reg.guide", "patreg.have"]) {
      expect(en[k], `en ${k}`).toBeTruthy();
      expect(hi[k], `hi ${k}`).toBeTruthy();
    }
  });
});
