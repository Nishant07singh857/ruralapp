import type { Metadata, Viewport } from "next";
// No global CSS here: (public) routes import public.css, the app
// shell imports globals.css — each surface ships only its own
// render-blocking stylesheet (Lighthouse LCP).
import { ToasterLazy } from "@/components/app/toaster-lazy";
import { ThemeProvider } from "@/components/app/theme-provider";
import { getSiteUrl } from "@/lib/routes";
import { HtmlLangSync } from "@/components/app/common/html-lang-sync";
import { cookies } from "next/headers";
import { bcp47ForLang, dirForLang, isEnabledLang, renderedLangForChoice } from "@/lib/i18n/registry";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Fonts: self-hosted Inter variable (Latin) + Noto Sans Indic subsets
// (public/fonts/*.woff2, scripts/fetch-fonts.mjs) as one "Swasth Sans"
// family with per-script unicode-range + font-display: swap in
// globals.css — no Google Fonts at build or runtime, consistent Indic
// rendering even on OEM Android builds with missing scripts, and the
// browser downloads only the scripts on screen (latin preloaded below
// when present). Files are fetched at build time by
// scripts/fetch-fonts.mjs, not committed. System stack remains fallback.
const fontVars = {
  "--font-geist-sans":
    "'Swasth Sans', 'Swasth Sans Fallback', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Bengali', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Kannada', 'Noto Sans Malayalam', 'Noto Sans Gujarati', 'Noto Sans Gurmukhi', 'Noto Sans Oriya', Arial, sans-serif",
  "--font-display":
    "'Swasth Display', 'Swasth Display Fallback', 'Fraunces', Georgia, 'Tiro Devanagari Hindi', 'Noto Serif Devanagari', serif",
  "--font-geist-mono":
    "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
} as React.CSSProperties;

export const metadata: Metadata = {
  // Absolute OG/canonical URLs resolve against this. Set
  // NEXT_PUBLIC_SITE_URL in production (see src/lib/routes.ts fallback).
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "Swasth — Find Medicine, Verified Pharmacy, Doctor and Lab",
    template: "%s | Swasth",
  },
  description:
    "Find medicine on Swasth, send a request to verified pharmacies if it is out of stock, get prescriptions verified by a pharmacist, and book doctor appointments and lab tests — for villages and small towns.",
  keywords: [
    "find medicine",
    "medicine search",
    "pharmacy near me",
    "verified pharmacy",
    "rural healthcare",
    "doctor appointment",
    "lab test",
    "prescription",
    // Hindi search terms for the same real services (no locale URLs
    // yet — see publicMetadata in (public)/_components.tsx).
    "दवाई खोजें",
    "दवाई नहीं मिल रही",
    "फार्मेसी",
    "डॉक्टर अपॉइंटमेंट",
    "लैब टेस्ट",
  ],
  authors: [{ name: "Swasth" }],
  icons: {
    // Single Swasth mark everywhere (logo.svg == icons/icon.svg geometry).
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/logo.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico"],
  },
  openGraph: {
    type: "website",
    siteName: "Swasth",
    locale: "en_IN",
    alternateLocale: ["hi_IN"],
    title: "Swasth — Find Medicine, Verified Pharmacy, Doctor and Lab",
    description:
      "Medicine search, verified pharmacy network, doctor appointments and lab tests — for villages and small towns.",
    url: "/",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Swasth — medicine, verified pharmacy, doctor and lab for villages and small towns" }],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og-image.png"],
    title: "Swasth — Find Medicine, Verified Pharmacy, Doctor and Lab",
    description:
      "Medicine search, verified pharmacy network, doctor appointments and lab tests — for villages and small towns.",
  },
  robots: { index: true, follow: true },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Swasth", statusBarStyle: "default" },
};

// viewportFit cover: env(safe-area-inset-*) is non-zero on notched
// phones, so bottom nav / mic / chat / toast clear the home indicator.
export const viewport: Viewport = { themeColor: "#0b3b36", width: "device-width", initialScale: 1, viewportFit: "cover" };

// Available font files (build-time fetched, may be absent offline)
// baked into the pre-paint preload script below.
const FONT_FILES = [
  "inter-latin-var",
  "fraunces-latin-var",
  "noto-devanagari-400",
  "tiro-devanagari-400",
  "noto-bengali-400",
  "noto-tamil-400",
  "noto-telugu-400",
  "noto-kannada-400",
  "noto-malayalam-400",
  "noto-gujarati-400",
  "noto-gurmukhi-400",
  "noto-oriya-400",
].filter((f) => existsSync(join(process.cwd(), "public", "fonts", `${f}.woff2`)));

function fontPreloadScript(): string {
  return (
    "(function(){try{var avail=" +
    JSON.stringify(FONT_FILES) +
    ";var l=null;var chosen=localStorage.getItem('swasth-lang-chosen');if(chosen){var s=JSON.parse(localStorage.getItem('swasth-store')||'{}');l=(s&&s.state&&s.state.lang)||chosen;" +
    // Existing Hindi users (choice only in localStorage, pre-cookie):
    // mirror it to the swasth-lang cookie pre-paint so the NEXT load
    // server-renders Hindi, and set <html lang/dir> now so screen
    // readers and Indic font rules are right from the first frame.
    "try{if(document.cookie.indexOf('swasth-lang=')<0)document.cookie='swasth-lang='+encodeURIComponent(l)+'; path=/; max-age=31536000; samesite=lax'}catch(_){}" +
    "if(l&&l!=='en'){document.documentElement.lang='hi-IN';document.documentElement.dir='ltr'}}" +
    // Cookie-only choice (localStorage cleared / new browser profile
    // with the cookie kept): the server already rendered that
    // language, so html lang/dir + font preloads must follow the
    // cookie too — re-audit 6 found lang="en-IN" under full Hindi UI.
    "if(!l){var cm=document.cookie.match(/(?:^|; )swasth-lang=([^;]*)/);if(cm){try{l=decodeURIComponent(cm[1])}catch(_){}}if(l&&l!=='en'){document.documentElement.lang='hi-IN';document.documentElement.dir='ltr'}}" +
    "if(!l){l='en'}" +
    "var m={hi:['noto-devanagari-400','tiro-devanagari-400'],mr:['noto-devanagari-400','tiro-devanagari-400'],bn:['noto-bengali-400'],ta:['noto-tamil-400'],te:['noto-telugu-400'],kn:['noto-kannada-400'],ml:['noto-malayalam-400'],gu:['noto-gujarati-400'],pa:['noto-gurmukhi-400'],or:['noto-oriya-400']};" +
    "var f=['inter-latin-var'];if(l!=='hi'&&l!=='mr')f.push('fraunces-latin-var');if(m[l])f=f.concat(m[l]);if(l!=='en'&&l!=='hi'&&l!=='mr')f.push('noto-devanagari-400');" +
    "for(var i=0;i<f.length;i++){if(avail.indexOf(f[i])<0)continue;var href='/fonts/'+f[i]+'.woff2';" +
    "if(document.querySelector('link[rel=\"preload\"][href=\"'+href+'\"]'))continue;" +
    "var e=document.createElement('link');e.rel='preload';e.as='font';e.type='font/woff2';e.crossOrigin='anonymous';e.href=href;document.head.appendChild(e)}}catch(_){}})()"
  );
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // WCAG 3.1.1 server-side (re-audit 6): when the swasth-lang cookie
  // carries an explicit choice the server renders that language
  // (public/auth Hindi SSR), so <html lang/dir> must say so in the
  // first byte — it used to stay "en" and the client sync only knew
  // the localStorage store, leaving lang="en-IN" under Hindi UI for
  // cookie-only visitors. No cookie = English default (owner rule).
  const cookieLang = (await cookies()).get("swasth-lang")?.value?.trim().toLowerCase();
  // Beta choices render majority Hindi (beta core + Hindi fallback),
  // so lang/dir declare Hindi/ltr — never ur-IN/rtl over a Hindi
  // body (re-audit 7). The picker + beta notice carry the choice.
  const lang = renderedLangForChoice(
    cookieLang && isEnabledLang(cookieLang) ? cookieLang : "en",
  );
  return (
    <html lang={bcp47ForLang(lang)} dir={dirForLang(lang)} suppressHydrationWarning>
      <head>
        {/* Font preloads — ONE pre-paint script is the only source
            (audit P2 perf). The old JSX <link rel="preload"> pair was
            emitted TWICE in the prerendered HTML (React hoisting +
            explicit <head>), and Fraunces Latin (67 KB) was preloaded
            even for Hindi readers whose display serif is Tiro
            Devanagari. This script mirrors the language resolution
            in src/store/app-store.ts (explicit choice in swasth-store
            wins; otherwise English — owner rule 2026-12-24, the
            browser language never auto-switches) and preloads:
              - Inter Latin always (brand, digits, Latin UI text);
              - Fraunces Latin only when the resolved language is
                NOT hi/mr (Devanagari display = Tiro, below);
              - the Indic body font for bn/ta/te/kn/ml/gu/pa/or,
                plus Noto Devanagari + Tiro for hi/mr.
            English users pay nothing extra on metered data; Hindi
            users no longer swap LCP text from a fallback face, nor
            download Fraunces they will not read. Only files that
            exist on disk are listed (fetched at build time by
            scripts/fetch-fonts.mjs, not committed — preloading a
            missing file would waste a request), and the script
            dedupes against any preload link already in the head.
            No-JS: no preload, fonts still load via CSS swap. */}
        <script
          dangerouslySetInnerHTML={{
            __html: fontPreloadScript(),
          }}
        />
      </head>
      <body
        style={fontVars}
        className="antialiased bg-background text-foreground"
      >
        {/* WCAG 2.4.1 bypass block: first tab stop, visible on focus
            (.skip-link in globals.css). Every shell renders
            <main id="main-content" tabIndex={-1}> (app-shell, public
            _components). Bilingual label; default lang is English
            (owner rule 2026-12-24), Hindi stays reachable at once. */}
        <a href="#main-content" className="skip-link">
          Skip to main content · मुख्य content पर जाएँ
        </a>
        <HtmlLangSync />
        {/* QueryProvider moved into AppShell: public pages never use
            react-query, so its chunk stays out of their first load. */}
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
        {/* All toast() calls import from 'sonner'; the Radix toaster
            (@/components/ui/toaster) is intentionally not mounted.
            Lazy: toasts fire on interaction, not first paint. */}
        <ToasterLazy />
      </body>
    </html>
  );
}
