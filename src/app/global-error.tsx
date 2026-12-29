'use client'

// Root-layout crash screen: globals.css / i18n may not have loaded, so
// this stays self-contained inline styles with the brand hex values
// (cream #faf7f0, ink #10201b, forest #0b3b36) and static English-first (English is the default language).
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: 'system-ui,sans-serif', display: 'flex', minHeight: '100dvh', alignItems: 'center', justifyContent: 'center', background: '#faf7f0', color: '#10201b', margin: 0 }}>
      <div style={{ textAlign: 'center', padding: 24, maxWidth: 480 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.35, margin: '0 0 8px' }}>Something went wrong</h1>
        <p style={{ fontSize: 17, lineHeight: 1.6, margin: '0 0 4px' }}>
          Please try again — your data is safe.
        </p>
        <p style={{ fontSize: 15, lineHeight: 1.6, margin: '0 0 20px', color: '#55665a' }}>
          कुछ गलत हुआ। कृपया पुनः प्रयास करें — आपका data सुरक्षित है।
        </p>
        <button
          onClick={() => reset()}
          style={{ background: '#0b3b36', color: '#fff', border: 0, borderRadius: 999, minHeight: 48, padding: '12px 28px', fontSize: 16, fontWeight: 600, cursor: 'pointer' }}
        >
          Try again · पुनः प्रयास
        </button>
      </div>
    </body></html>
  )
}
