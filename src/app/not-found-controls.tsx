'use client'

// Header controls for the 404 page, at parity with the site header
// (re-audit 6: it lacked the language dropdown, large-text and voice
// the public header carries). Inline styles only — the 404
// deliberately imports no surface stylesheet (see not-found.tsx), so
// no Tailwind here. Language: a native <select> over the 13 enabled
// languages (native-script names), writes the explicit choice
// (localStorage + swasth-lang cookie) and opens home in it. Voice:
// turns voice operation on and opens home, where the voice entry
// lives (patient section only, same as the site header button).
// Large-text + theme flip the same persisted prefs the site uses.
// Dark theming + phone labels live in not-found.tsx CSS (.nf-btn /
// .nf-lang-select / .nf-tool-label, re-audit 7): controls carry the
// classes, and voice/large/theme show visible text labels on phones
// like the site toolbar — icon-only was a parity gap for the
// low-literacy audience this page serves.
import * as React from 'react'
import { ENABLED_LANGUAGES } from '@/lib/i18n/registry'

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

function MicIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  )
}
function TypeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="9" x2="15" y1="20" y2="20" />
      <line x1="12" x2="12" y1="4" y2="20" />
    </svg>
  )
}

export function NotFoundControls({ initialLang = 'en', hindi = false }: { initialLang?: string; hindi?: boolean }) {
  const [dark, setDark] = React.useState(false)
  const [largeText, setLargeText] = React.useState(false)
  const [lang, setLang] = React.useState(initialLang)
  React.useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'))
    setLargeText(document.documentElement.classList.contains('large-text'))
    const m = document.cookie.match(/(?:^|;\s*)swasth-lang=([^;]*)/)
    if (m) {
      try {
        const code = decodeURIComponent(m[1]).trim().toLowerCase()
        if (ENABLED_LANGUAGES.some((l) => l.code === code)) setLang(code)
      } catch {
        // malformed cookie: keep English
      }
    }
  }, [])
  const choose = (code: string) => {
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
  const toggleLargeText = () => {
    const next = !largeText
    setLargeText(next)
    document.documentElement.classList.toggle('large-text', next)
    try {
      localStorage.setItem('swasth-large-text', next ? '1' : '0')
    } catch {
      // session-only preference
    }
  }
  const openVoice = () => {
    try {
      localStorage.setItem('swasth-voice-operation', 'on')
    } catch {
      // voice defaults on anyway
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/'
  }
  const hi = hindi
  return (
    <>
      <span className="nf-controls" style={{ display: 'inline-flex', flexWrap: 'nowrap', gap: 8, alignItems: 'center' }}>
        <label className="nf-lang-label" style={{ display: 'inline-flex', alignItems: 'center' }}>
          <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
            {hi ? 'भाषा चुनिए' : 'Choose language'}
          </span>
          <select
            className="nf-btn nf-lang-select"
            value={lang}
            onChange={(e) => choose(e.target.value)}
            style={{ ...btn, appearance: 'none', WebkitAppearance: 'none', maxWidth: 150, paddingRight: 28, backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%2714%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%2355665a%27 stroke-width=%272.5%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}
          >
            {ENABLED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeName}
              </option>
            ))}
          </select>
        </label>
      </span>
      {/* Voice / large-text / theme: same toolbar the site header
          shows on phones (second row there, inline here on desktop)
          — see .nf-tools rules in not-found.tsx. */}
      <span className="nf-tools" style={{ display: 'inline-flex', flexWrap: 'nowrap', gap: 8, alignItems: 'center' }}>
        <button
          type="button"
          className="nf-btn"
          style={iconBtn}
          onClick={openVoice}
          aria-label={hi ? 'आवाज़ — होम पेज पर बोलकर खोलिए' : 'Voice — open the home page and speak'}
        >
          <MicIcon />
          <span className="nf-tool-label" aria-hidden>{hi ? 'आवाज़' : 'Voice'}</span>
        </button>
        <button
          type="button"
          className="nf-btn nf-large"
          style={{ ...iconBtn, ...(largeText ? { background: '#e3efe7', boxShadow: 'inset 0 0 0 2px #7a560f' } : null) }}
          onClick={toggleLargeText}
          aria-pressed={largeText}
          aria-label={hi ? 'बड़ा अक्षर' : 'Large text'}
        >
          <TypeIcon />
          <span className="nf-tool-label" aria-hidden>{hi ? 'बड़ा अक्षर' : 'Large text'}</span>
        </button>
        <button
          type="button"
          className="nf-btn"
          style={iconBtn}
          onClick={toggleTheme}
          aria-pressed={dark}
          aria-label={hi ? (dark ? 'हल्का थीम' : 'गहरा थीम') : dark ? 'Light theme' : 'Dark theme'}
        >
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
          <span className="nf-tool-label" aria-hidden>{hi ? 'थीम' : 'Theme'}</span>
        </button>
      </span>
    </>
  )
}
