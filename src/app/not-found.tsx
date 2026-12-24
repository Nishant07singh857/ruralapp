import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import { HeartPulse } from 'lucide-react'
import { NotFoundControls } from './not-found-controls'
import { isBetaLang, isEnabledLang } from '@/lib/i18n/registry'

export const metadata: Metadata = {
  title: 'Page not found · Page नहीं मिला',
  robots: { index: false, follow: false },
}

// Inline styles on purpose (same pattern as global-error.tsx): a CSS
// import here leaked the public stylesheet into every app route's
// first load, including /login (Lighthouse LCP). Brand hex values:
// cream #faf7f0, ink #10201b, forest #0b3b36, lime #e8c476.
//
// Dark mode (re-audit 7): the WHOLE shell themes — header, footer,
// wordmark, nav, login pill and the controls (not-found-controls
// .nf-btn/.nf-lang-select) — previously only the body went dark and
// the header/footer stayed ivory with an invisible wordmark and
// blank-looking controls. Rules key off html.dark (explicit choice)
// and, for OS-dark with no explicit light choice, the media query
// scoped to html:not(.light) so a chosen light theme is respected.
//
// Language (re-audit 7): the swasth-lang cookie decides server-side.
// Hindi renders the full page in Hindi (nav, body, footer, login);
// a beta choice renders Hindi too (its rendered majority language,
// with the beta note) while the selector still shows the choice;
// English is the default and keeps one Hindi subline for Hindi
// readers who land here without a choice.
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

const DARK_RULE_LIST = [
  '.nf-shell{background:#071f1b!important;color:#faf7f0!important}',
  '.nf-header{background:#071f1b!important;border-bottom-color:#1d453c!important}',
  '.nf-foot{background:#071f1b!important}',
  '.nf-wordmark{color:#faf7f0!important}',
  '.nf-dot{color:#e8c476!important}',
  '.nf-main{color:#faf7f0!important}',
  '.nf-sub{color:#b9cdb4!important}',
  '.nf-card{background:#0c2e28!important;color:#faf7f0!important;border-color:#2e6252!important}',
  '.nf-foot a{color:#b9cdb4!important}',
  '.nf-nav a{color:#b9cdb4!important}',
  '.nf-login{background:#e8c476!important;color:#10201b!important}',
  '.nf-primary{background:#e8c476!important;color:#10201b!important}',
  '.nf-btn{background:rgba(255,255,255,0.08)!important;border-color:#2e6252!important;color:#faf7f0!important}',
  '.nf-lang-select{background-color:rgba(255,255,255,0.08)!important;border-color:#2e6252!important;color:#faf7f0!important;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%2714%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23faf7f0%27 stroke-width=%272.5%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 10px center!important}',
  '.nf-lang-select option{color:#10201b}',
  '.nf-large[aria-pressed="true"]{background:#175040!important;box-shadow:inset 0 0 0 2px #e8c476!important}',
]
const DARK_RULES = DARK_RULE_LIST.map((r) => `.dark ${r}`).join('')
const OS_DARK_RULES = DARK_RULE_LIST.map((r) => `html:not(.light) ${r}`).join('')

const NF_CSS =
  DARK_RULES +
  `@media (prefers-color-scheme: dark){${OS_DARK_RULES}}` +
  '.nf-tool-label{display:none}' +
  '@media (max-width:639px){.nf-nav{display:none!important}.nf-header-inner{flex-wrap:wrap!important;gap:6px 8px!important;padding:8px 12px!important}.nf-controls{gap:6px!important;margin-left:auto;order:2}.nf-lang-select{min-height:44px!important;padding:6px 28px 6px 12px!important;font-size:14px!important;max-width:132px!important}.nf-login{order:3;min-height:44px!important;height:44px!important;padding:6px 14px!important;font-size:15px!important}.nf-tools{order:4;flex-basis:100%;justify-content:center;gap:8px!important;padding:2px 0 4px}.nf-tools button{width:auto!important;min-height:44px!important;padding:0 14px!important;gap:7px!important}.nf-tool-label{display:inline!important;font-size:14px}.nf-wordmark{font-size:22px!important;min-height:44px!important;order:1}}' +
  '.large-text .nf-main h1{font-size:45px!important}.large-text .nf-main p{font-size:20px!important}.large-text .nf-foot a{font-size:17px!important}'

export default async function NotFound() {
  const raw = (await cookies()).get('swasth-lang')?.value?.trim().toLowerCase()
  const choice = raw && isEnabledLang(raw) ? raw : 'en'
  const hindi = choice !== 'en'
  const beta = isBetaLang(choice)
  const nav: Array<[string, string]> = hindi
    ? [['/medicines', 'दवाएँ'], ['/doctors', 'डॉक्टर'], ['/labs', 'लैब टेस्ट'], ['/pharmacies', 'फार्मेसी'], ['/help', 'मदद']]
    : [['/medicines', 'Medicines'], ['/doctors', 'Doctors'], ['/labs', 'Lab Tests'], ['/pharmacies', 'Pharmacy'], ['/help', 'Help']]
  const foot: Array<[string, string]> = [
    ...nav,
    ['/legal/privacy', hindi ? 'गोपनीयता' : 'Privacy'],
    ['/legal/terms', hindi ? 'शर्तें' : 'Terms'],
  ]
  return (
    <div className="nf-shell" style={{ display: 'flex', minHeight: '100dvh', flexDirection: 'column', background: '#faf7f0', color: '#10201b' }}>
      <style>{NF_CSS}</style>
      <header className="nf-header" style={{ borderBottom: '1px solid rgba(11,59,54,0.12)', fontFamily: 'system-ui, sans-serif' }}>
        <div className="nf-header-inner" style={{ display: 'flex', alignItems: 'center', gap: 16, width: '100%', maxWidth: 1280, margin: '0 auto', boxSizing: 'border-box', padding: '10px 20px' }}>
        <Link href="/" className="nf-wordmark" aria-label={hindi ? 'Swasth — होम' : 'Swasth — home'} style={{ display: 'inline-flex', minHeight: 48, alignItems: 'center', fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 26, fontWeight: 700, color: '#0b3b36', textDecoration: 'none' }}>
          Swasth<span className="nf-dot" style={{ color: '#7a560f' }}>.</span>
        </Link>
        <nav className="nf-nav" aria-label={hindi ? 'मुख्य' : 'Main'} style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
          {nav.map(([href, label]) => (
            <Link key={href} href={href} style={{ display: 'inline-flex', minHeight: 48, alignItems: 'center', padding: '0 14px', borderRadius: 999, color: '#55665a', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>
              {label}
            </Link>
          ))}
        </nav>
        <NotFoundControls initialLang={choice} hindi={hindi} />
        <Link href="/login" className="nf-login" style={{ ...pill, background: '#0b3b36', color: '#faf7f0', minHeight: 48, padding: '8px 20px' }}>
          {hindi ? 'लॉगिन' : 'Login'}
        </Link>
        </div>
      </header>
    <main
      id="main-content"
      tabIndex={-1}
      className="nf-main"
      style={{
        display: 'flex',
        flex: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: '24px 16px',
        textAlign: 'center',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      {/* Root layout's skip-link CSS lives in the surface stylesheets,
          which this route deliberately does not import — keep it
          off-screen until keyboard focus with a local rule. */}
      <style>{`.skip-link{position:absolute;left:.5rem;top:-6rem;z-index:100;padding:.75rem 1rem;border-radius:999px;background:#0b3b36;color:#fff;font-weight:700;font-family:system-ui,sans-serif;transition:top .15s ease-out}.skip-link:focus-visible{top:.5rem}`}</style>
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
      <h1 style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 36, fontWeight: 600, lineHeight: 1.15, margin: 0 }}>
        {hindi ? 'यह पेज नहीं मिला' : 'This page was not found'}
      </h1>
      <p className="nf-sub" style={{ maxWidth: 448, fontSize: 16, lineHeight: 1.6, color: '#55665a', margin: 0 }}>
        {hindi
          ? 'हो सकता है लिंक पुराना हो या पता गलत लिखा गया हो। नीचे दवा खोजिए, होम पेज खोलिए या मदद लीजिए।'
          : 'The link may be old or the address mistyped. Search medicines, open the app, or get help below.'}
      </p>
      {beta ? (
        <p className="nf-sub" role="note" style={{ maxWidth: 448, fontSize: 14, lineHeight: 1.6, color: '#55665a', margin: 0 }}>
          बीटा — कुछ पाठ हिंदी में दिख सकता है
        </p>
      ) : !hindi ? (
        <p className="nf-sub" lang="hi-IN" style={{ maxWidth: 448, fontSize: 14, lineHeight: 1.6, color: '#55665a', margin: 0 }}>
          यह पेज नहीं मिला — हो सकता है लिंक पुराना हो या पता गलत लिखा गया हो।
        </p>
      ) : null}
      <nav aria-label={hindi ? 'पेज नहीं मिला' : 'Not found'} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
        <Link href="/medicines" className="nf-primary" style={{ ...pill, background: '#0b3b36', color: '#faf7f0' }}>
          {hindi ? 'दवा खोजें' : 'Search medicines'}
        </Link>
        <Link href="/" className="nf-card" style={{ ...pill, borderRadius: 14, border: '1px solid #d8ddd2', background: '#ffffff', color: '#10201b' }}>
          {hindi ? 'होम पेज' : 'Home page'}
        </Link>
        <Link href="/help" className="nf-card" style={{ ...pill, borderRadius: 14, border: '1px solid #d8ddd2', background: '#ffffff', color: '#10201b' }}>
          {hindi ? 'मदद' : 'Help'}
        </Link>
      </nav>
    </main>
      <footer className="nf-foot" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 8px', padding: '16px 20px 28px', fontFamily: 'system-ui, sans-serif', fontSize: 14 }}>
        {foot.map(([href, label]) => (
          <Link key={href} href={href} style={{ display: 'inline-flex', minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', padding: '0 10px', borderRadius: 10, color: '#55665a', textDecoration: 'none', fontWeight: 600 }}>
            {label}
          </Link>
        ))}
      </footer>
    </div>
  )
}
