import type { Metadata } from 'next'
import Link from 'next/link'
import { HeartPulse } from 'lucide-react'
import { NotFoundControls } from './not-found-controls'

export const metadata: Metadata = {
  title: 'Page not found · Page नहीं मिला',
  robots: { index: false, follow: false },
}

// Inline styles on purpose (same pattern as global-error.tsx): a CSS
// import here leaked the public stylesheet into every app route's
// first load, including /login (Lighthouse LCP). Brand hex values:
// cream #faf7f0, ink #10201b, forest #0b3b36, lime #e8c476.
const pill: React.CSSProperties = {
  display: 'inline-flex',
  minHeight: 48,
  height: 52,
  boxSizing: 'border-box',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 999,
  padding: '10px 22px',
  fontSize: 16,
  lineHeight: 1.25,
  fontWeight: 600,
  textDecoration: 'none',
}

export default function NotFound() {
  return (
    <div style={{ display: 'flex', minHeight: '100dvh', flexDirection: 'column', background: '#faf7f0' }}>
      <style>{`.dark .nf-shell{background:#071f1b!important}.dark .nf-main{color:#faf7f0!important}.dark .nf-sub{color:#b9cdb4!important}.dark .nf-card{background:#0c2e28!important;color:#faf7f0!important;border-color:#1d453c!important}.dark .nf-foot a{color:#b9cdb4!important}.dark .nf-nav a{color:#b9cdb4!important}@media (prefers-color-scheme: dark){.nf-shell{background:#071f1b!important}.nf-main{color:#faf7f0!important}.nf-sub{color:#b9cdb4!important}.nf-card{background:#0c2e28!important;color:#faf7f0!important;border-color:#1d453c!important}.nf-foot a{color:#b9cdb4!important}.nf-nav a{color:#b9cdb4!important}}@media (max-width:639px){.nf-nav{display:none!important}.nf-header-inner{flex-wrap:wrap!important;gap:6px 8px!important;padding:8px 12px!important}.nf-controls{gap:6px!important;margin-left:auto;order:2}.nf-lang-select{min-height:44px!important;padding:6px 28px 6px 12px!important;font-size:14px!important;max-width:132px!important}.nf-login{order:3;min-height:44px!important;height:44px!important;padding:6px 14px!important;font-size:15px!important}.nf-tools{order:4;flex-basis:100%;justify-content:center;gap:10px!important;padding:2px 0 4px}.nf-tools button{width:44px!important;min-height:44px!important;padding:0!important}.nf-wordmark{font-size:22px!important;min-height:44px!important;order:1}}.large-text .nf-main h1{font-size:45px!important}.large-text .nf-main p{font-size:20px!important}.large-text .nf-foot a{font-size:17px!important}`}</style>
      <header className="nf-header" style={{ borderBottom: '1px solid rgba(11,59,54,0.12)', fontFamily: 'system-ui, sans-serif' }}>
        <div className="nf-header-inner" style={{ display: 'flex', alignItems: 'center', gap: 16, width: '100%', maxWidth: 1280, margin: '0 auto', boxSizing: 'border-box', padding: '10px 20px' }}>
        <Link href="/" className="nf-main nf-wordmark" aria-label="Swasth — home" style={{ display: 'inline-flex', minHeight: 48, alignItems: 'center', fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 26, fontWeight: 700, color: '#0b3b36', textDecoration: 'none' }}>
          Swasth<span style={{ color: '#7a560f' }}>.</span>
        </Link>
        <nav className="nf-nav" aria-label="Main" style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
          {[['/medicines', 'Medicines'], ['/doctors', 'Doctors'], ['/labs', 'Lab Tests'], ['/pharmacies', 'Pharmacy'], ['/help', 'Help']].map(([href, label]) => (
            <Link key={href} href={href} style={{ display: 'inline-flex', minHeight: 48, alignItems: 'center', padding: '0 14px', borderRadius: 999, color: '#55665a', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>
              {label}
            </Link>
          ))}
        </nav>
        <NotFoundControls />
        <Link href="/login" className="nf-login" style={{ ...pill, background: '#0b3b36', color: '#faf7f0', minHeight: 48, padding: '8px 20px' }}>
          Login
        </Link>
        </div>
      </header>
    <main
      id="main-content"
      tabIndex={-1}
      className="nf-shell nf-main"
      style={{
        display: 'flex',
        flex: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        background: '#faf7f0',
        color: '#10201b',
        padding: '0 16px',
        textAlign: 'center',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      {/* Root layout's skip-link CSS lives in the surface stylesheets,
          which this route deliberately does not import — keep it
          off-screen until keyboard focus with a local rule. */}
      <style>{`.skip-link{position:absolute;left:.5rem;top:-4rem;z-index:100;padding:.75rem 1rem;border-radius:999px;background:#0b3b36;color:#fff;font-weight:700;font-family:system-ui,sans-serif;transition:top .15s ease-out}.skip-link:focus-visible{top:.5rem}`}</style>
      <span
        style={{
          display: 'flex',
          height: 48,
          width: 48,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 16,
          background: '#0b3b36',
          color: '#e8c476',
        }}
      >
        <HeartPulse size={24} aria-hidden />
      </span>
      {/* English first: English is the default language (owner rule
          2026-12-24); Hindi follows for Hindi readers. */}
      <h1 style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 36, fontWeight: 600, lineHeight: 1.15, margin: 0 }}>
        This page was not found
      </h1>
      <p className="nf-sub" style={{ maxWidth: 448, fontSize: 16, lineHeight: 1.6, color: '#55665a', margin: 0 }}>
        The link may be old or the address mistyped. Search medicines,
        open the app, or get help below.
      </p>
      <p className="nf-sub" style={{ maxWidth: 448, fontSize: 14, lineHeight: 1.6, color: '#55665a', margin: 0 }}>
        यह पेज नहीं मिला — हो सकता है लिंक पुराना हो या पता गलत लिखा गया हो।
      </p>
      <nav aria-label="Not found" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
        <Link href="/medicines" style={{ ...pill, background: '#0b3b36', color: '#faf7f0' }}>
          Search medicines · दवा खोजें
        </Link>
        <Link href="/" className="nf-card" style={{ ...pill, border: '1px solid #d8ddd2', background: '#ffffff', color: '#10201b' }}>
          Home page
        </Link>
        <Link href="/help" className="nf-card" style={{ ...pill, border: '1px solid #d8ddd2', background: '#ffffff', color: '#10201b' }}>
          Help · मदद
        </Link>
      </nav>
    </main>
      <footer className="nf-foot" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 20px', padding: '16px 20px 28px', fontFamily: 'system-ui, sans-serif', fontSize: 14 }}>
        {[
          ['/medicines', 'Medicines'],
          ['/doctors', 'Doctors'],
          ['/labs', 'Lab Tests'],
          ['/pharmacies', 'Pharmacy'],
          ['/help', 'Help'],
          ['/legal/privacy', 'Privacy'],
          ['/legal/terms', 'Terms'],
        ].map(([href, label]) => (
          <Link key={href} href={href} style={{ display: 'inline-flex', minHeight: 48, alignItems: 'center', color: '#55665a', textDecoration: 'none', fontWeight: 600 }}>
            {label}
          </Link>
        ))}
      </footer>
    </div>
  )
}
