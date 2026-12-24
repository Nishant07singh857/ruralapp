'use client'

// Language + theme controls for the 404 page (re-audit round 3: it
// had neither). Inline styles only — the 404 deliberately imports no
// surface stylesheet (see not-found.tsx), so no Tailwind here.
// Language: writes the explicit choice (localStorage + swasth-lang
// cookie) and opens the home page in it. Theme: flips the explicit
// swasth-theme choice and the .dark class the 404 CSS keys off.
import * as React from 'react'

const btn: React.CSSProperties = {
  display: 'inline-flex',
  minHeight: 48,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 999,
  border: '1px solid #c9d4c0',
  background: 'rgba(255,255,255,0.7)',
  color: 'inherit',
  padding: '8px 16px',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'system-ui, sans-serif',
}
const iconBtn: React.CSSProperties = { ...btn, width: 48, padding: 0 }

export function NotFoundControls() {
  const [dark, setDark] = React.useState(false)
  // Single toggle pill showing the OTHER language (site-header
  // pattern): two language buttons + theme stacked the mobile 404
  // header to 181px (re-audit 5). Default English, so the pill
  // offers हिंदी until the cookie says Hindi.
  const [lang, setLang] = React.useState<'en' | 'hi'>('en')
  React.useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'))
    if (/(?:^|;\s*)swasth-lang=hi(?:;|$)/.test(document.cookie)) setLang('hi')
  }, [])
  const choose = (code: 'en' | 'hi') => {
    try {
      localStorage.setItem('swasth-lang-chosen', code)
      document.cookie = `swasth-lang=${code}; path=/; max-age=31536000; samesite=lax`
    } catch {
      // storage unavailable: still navigate home
    }
    // Full load on purpose: the home page must server-render in the
    // language just chosen (cookie), not client-swap into it.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/'
  }
  const toggleTheme = () => {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle('dark', next)
    try {
      localStorage.setItem('swasth-theme', next ? 'dark' : 'light')
    } catch {
      // session-only theme
    }
  }
  return (
    <span className="nf-controls" style={{ display: 'inline-flex', flexWrap: 'nowrap', gap: 8, alignItems: 'center' }}>
      <button
        type="button"
        style={btn}
        onClick={() => choose(lang === 'hi' ? 'en' : 'hi')}
        aria-label={lang === 'hi' ? 'Open the home page in English' : 'हिंदी में होम पेज खोलें'}
      >
        {lang === 'hi' ? 'English' : 'हिंदी'}
      </button>
      <button
        type="button"
        style={iconBtn}
        onClick={toggleTheme}
        aria-pressed={dark}
        aria-label={dark ? 'Light theme · हल्का थीम' : 'Dark theme · गहरा थीम'}
      >
        {/* Lucide moon/sun paths — the old text glyphs rendered
            tiny and off-baseline next to the site header's icons. */}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {dark ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </>
          ) : (
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          )}
        </svg>
      </button>
    </span>
  )
}
