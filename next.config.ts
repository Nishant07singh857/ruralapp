import type { NextConfig } from "next";

// Content-Security-Policy: as strict as a stock Next.js app allows without
// a nonce pipeline. Next injects inline bootstrap scripts/styles, hence
// 'unsafe-inline' for script/style. A per-request nonce (the only way to
// drop it) forces every route dynamic — root layout already reads the
// language cookie, and nonce would also kill static shells/prerender
// headroom on the free host; re-evaluate when hosting is always-on.
// Inline event-handler attributes are banned outright below. Razorpay Checkout needs its script, API
// connect, and iframe origins. Images: self + https (pharmacy/medicine
// photos, Firebase/Supabase storage) + data:/blob: (previews).
const isDev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  // Dev only: webpack's dev runtime/HMR evaluates modules with eval();
  // without 'unsafe-eval' the dev server serves HTML that never
  // hydrates (batch A QA blocker). Production CSP is unchanged.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com https://accounts.google.com https://www.gstatic.com`,
  "style-src 'self' 'unsafe-inline'",
  "script-src-attr 'none'",
  "img-src 'self' https: data: blob:",
  "font-src 'self' data:",
  // Sentry ingest (env-gated reporter in src/lib/sentry.ts) — wildcard
  // ingest subdomain; harmless when no DSN is configured.
  "connect-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io https://accounts.google.com https://fcmregistrations.googleapis.com https://firebaseinstallations.googleapis.com",
  // Consult video (env-gated Daily/Jitsi): provider room iframes only.
  "frame-src https://accounts.google.com https://checkout.razorpay.com https://api.razorpay.com https://*.daily.co https://meet.jit.si",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "manifest-src 'self'",
  // Prod is HTTPS-only (Render/Caddy); upgrade any stray http subresource.
  // Omitted in dev so plain-http localhost keeps working.
  ...(process.env.NODE_ENV === "production" ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  // HSTS: only meaningful over HTTPS (Caddy terminates TLS in prod);
  // browsers ignore it on plain-http localhost.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // camera/microphone: self + consult video providers (doctor consult);
    // everything else stays denied.
    value: "camera=(self \"https://*.daily.co\" \"https://meet.jit.si\"), microphone=(self \"https://*.daily.co\" \"https://meet.jit.si\"), geolocation=(self), payment=(self \"https://checkout.razorpay.com\")",
  },
  { key: "Content-Security-Policy", value: csp },
  // Isolate the browsing-context group; allow-popups keeps Google sign-in
  // and Razorpay checkout popups working. (COEP intentionally omitted:
  // it would break the Daily/Jitsi/Razorpay cross-origin iframes.)
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Origin-Agent-Cluster", value: "?1" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  compress: true,
  experimental: {
    // Tree-shake heavy barrel imports (icons/charts) out of first load.
    optimizePackageImports: ["lucide-react"],
  },
  images: {
    // Audit item 44: without remotePatterns, next/image throws at
    // runtime for ANY external medicine photo. Only our own storage
    // hosts go through the optimizer (an open `**` pattern would let
    // anyone use the server as an image-fetch proxy). Arbitrary
    // admin-entered photo URLs render `unoptimized` in
    // medicine-image.tsx (browser-direct, CSP img-src https:) with an
    // onError placeholder fallback — no crash either way.
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "storage.googleapis.com" },
      { protocol: "https", hostname: "firebasestorage.googleapis.com" },
      { protocol: "https", hostname: "*.googleusercontent.com" },
    ],
  },
  typescript: {
    // Typecheck runs in CI (`bun run typecheck` = tsc --noEmit), not
    // inside `next build`: in-build typecheck OOMs (~2GB heap) on the
    // Render free tier and blocked every deploy (2026-12-25, PR #38/#40
    // merges). Real type errors still fail CI; this only moves where
    // the check runs so deploys can complete.
    ignoreBuildErrors: true,
  },
  reactStrictMode: true,
  async redirects() {
    return [
      {
        // One pharmacy registration path (re-audit 2026-12-24): the
        // page-level redirect() streamed a 200 skeleton shell that
        // never navigated (blank white page). A config redirect is a
        // real 307 before any rendering.
        source: "/pharmacy-register",
        destination: "/partner-apply?role=PHARMACY",
        permanent: false,
      },
      // Common short legal URLs people type/share (senior audit
      // 2026-12-29: /privacy and /terms were 404).
      { source: "/privacy", destination: "/legal/privacy", permanent: false },
      { source: "/terms", destination: "/legal/terms", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/_next/static/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/icons/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      { source: "/firebase-messaging-sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      { source: "/manifest.webmanifest", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      { source: "/:path*", headers: securityHeaders },
    ];
  },
};

export default nextConfig;
