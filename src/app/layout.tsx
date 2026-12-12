import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/app/theme-provider";
import { getSiteUrl } from "@/lib/routes";
import { QueryProvider } from "@/components/app/query-provider";
import { HtmlLangSync } from "@/components/app/common/html-lang-sync";

// Fonts (perf, Worker E): no next/font/google — that fetched Geist from
// Google Fonts at build time (build breaks offline / on blocked
// networks, and Geist has no Devanagari). No font files exist in the
// repo to self-host via next/font/local, so we use the platform font
// stack with Indic fallbacks (Noto Sans Devanagari ships on Android,
// the primary rural device). globals.css reads --font-geist-sans /
// --font-geist-mono, set inline on <body> below. To self-host later:
// drop woff2 files in src/app/fonts/ and switch to next/font/local.
const fontVars = {
  "--font-geist-sans":
    "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', 'Hind', Arial, sans-serif",
  "--font-geist-mono":
    "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
} as React.CSSProperties;

export const metadata: Metadata = {
  // Absolute OG/canonical URLs resolve against this. Set
  // NEXT_PUBLIC_SITE_URL in production (see src/lib/routes.ts fallback).
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "Swasth — दवा खोजें, Verified Pharmacy, Doctor और Lab",
    template: "%s | Swasth",
  },
  description:
    "Swasth पर दवा खोजें, stock न हो तो verified pharmacies को request भेजें, prescription pharmacist से verify करवाएँ, doctor appointment और lab test book करें — गाँव और छोटे शहरों के लिए।",
  keywords: [
    "दवा खोजें",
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
    icon: "/logo.svg",
  },
  openGraph: {
    type: "website",
    siteName: "Swasth",
    locale: "hi_IN",
    title: "Swasth — दवा खोजें, Verified Pharmacy, Doctor और Lab",
    description:
      "दवा खोज, verified pharmacy नेटवर्क, doctor appointment और lab test — गाँव और छोटे शहरों के लिए।",
    url: "/",
  },
  twitter: {
    card: "summary",
    title: "Swasth — दवा खोजें, Verified Pharmacy, Doctor और Lab",
    description:
      "दवा खोज, verified pharmacy नेटवर्क, doctor appointment और lab test — गाँव और छोटे शहरों के लिए।",
  },
  robots: { index: true, follow: true },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Swasth", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0e7a5f", width: "device-width", initialScale: 1 };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hi" suppressHydrationWarning>
      <body
        style={fontVars}
        className="antialiased bg-background text-foreground"
      >
        {/* WCAG 2.4.1 bypass block: first tab stop, visible on focus
            (.skip-link in globals.css). Every shell renders
            <main id="main-content" tabIndex={-1}> (app-shell, public
            _components). Hindi-first label to match default lang="hi". */}
        <a href="#main-content" className="skip-link">
          मुख्य सामग्री पर जाएँ / Skip to main content
        </a>
        <HtmlLangSync />
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
          <QueryProvider>{children}</QueryProvider>
        </ThemeProvider>
        {/* All toast() calls import from 'sonner'; the Radix toaster
            (@/components/ui/toaster) is intentionally not mounted. */}
        <Toaster richColors />
      </body>
    </html>
  );
}
