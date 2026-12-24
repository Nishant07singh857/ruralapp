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
  background: 'transparent',
  color: 'inherit',
  padding: '8px 16px',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'system-ui, sans-serif',
}

export function NotFoundControls() {
  const [dark, setDark] = React.useState(false)
  React.useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'))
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
    <span className="nf-controls" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <button type="button" style={btn} onClick={() => choose('hi')} aria-label="हिंदी में होम पेज खोलें">
        हिंदी
      </button>
      <button type="button" style={btn} onClick={() => choose('en')} aria-label="Open the home page in English">
        English
      </button>
      <button
        type="button"
        style={btn}
        onClick={toggleTheme}
        aria-pressed={dark}
        aria-label={dark ? 'Light theme · हल्का थीम' : 'Dark theme · गहरा थीम'}
      >
        {dark ? '☀' : '☾'}
      </button>
    </span>
  )
}
