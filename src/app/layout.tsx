import type { Metadata, Viewport } from "next";
// No global CSS here: (public) routes import public.css, the app
// shell imports globals.css — each surface ships only its own
// render-blocking stylesheet (Lighthouse LCP).
import { ToasterLazy } from "@/components/app/toaster-lazy";
import { ThemeProvider } from "@/components/app/theme-provider";
import { getSiteUrl } from "@/lib/routes";
import { HtmlLangSync } from "@/components/app/common/html-lang-sync";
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

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Preload only the latin subset (LCP text; the devanagari variable
            file is ~120 KB and loads via CSS unicode-range when needed),
            and only when the woff2 exists — files are fetched at build
            time by scripts/fetch-fonts.mjs, not committed. Preloading a
            missing file would waste a request on every page. */}
        {["inter-latin-var.woff2", "fraunces-latin-var.woff2"]
          .filter((f) => existsSync(join(process.cwd(), "public", "fonts", f)))
          .map((f) => (
            <link
              key={f}
              rel="preload"
              href={`/fonts/${f}`}
              as="font"
              type="font/woff2"
              crossOrigin="anonymous"
            />
          ))}
        {/* Indic preload, conditional (audit B-P3): a Hindi-first user
            reads Devanagari LCP text, but preloading the 120 KB Noto
            Devanagari + 99 KB Tiro on every route taxes English users
            on metered 4G. This pre-paint script mirrors the language
            resolution in src/store/app-store.ts (explicit choice in
            swasth-store wins; otherwise a Hindi browser language) and
            preloads only the script the user will actually read.
            Other Indic languages get their body font; Devanagari also
            gets the Tiro display serif. Runs before body parse, so
            the fetch starts with the CSS, not after hydration. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var l=null;if(localStorage.getItem('swasth-lang-chosen')){var s=JSON.parse(localStorage.getItem('swasth-store')||'{}');l=s&&s.state&&s.state.lang}if(!l){var n=(navigator.languages&&navigator.languages[0])||navigator.language||'';l=n.toLowerCase().indexOf('hi')===0?'hi':'en'}var m={hi:['noto-devanagari-400','tiro-devanagari-400'],mr:['noto-devanagari-400','tiro-devanagari-400'],bn:['noto-bengali-400'],ta:['noto-tamil-400'],te:['noto-telugu-400'],kn:['noto-kannada-400'],ml:['noto-malayalam-400'],gu:['noto-gujarati-400'],pa:['noto-gurmukhi-400'],or:['noto-oriya-400']};var f=m[l];if(!f)return;for(var i=0;i<f.length;i++){var e=document.createElement('link');e.rel='preload';e.as='font';e.type='font/woff2';e.crossOrigin='anonymous';e.href='/fonts/'+f[i]+'.woff2';document.head.appendChild(e)}}catch(_){}})()",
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
            _components). Hindi-first label to match default lang="en". */}
        <a href="#main-content" className="skip-link">
          मुख्य content पर जाएँ · Skip to main content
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
