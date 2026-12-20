'use client'

// Root-layout crash screen: globals.css / i18n may not have loaded, so
// this stays self-contained inline styles with the brand hex values
// (cream #f7f8f1, ink #12211a, forest #0b3d2a) and static Hindi+English.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="hi"><body style={{ fontFamily: 'system-ui,sans-serif', display: 'flex', minHeight: '100dvh', alignItems: 'center', justifyContent: 'center', background: '#f7f8f1', color: '#12211a', margin: 0 }}>
      <div style={{ textAlign: 'center', padding: 24, maxWidth: 480 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.35, margin: '0 0 8px' }}>कुछ गलत हुआ</h1>
        <p style={{ fontSize: 17, lineHeight: 1.6, margin: '0 0 4px' }}>
          कृपया पुनः प्रयास करें। आपका data सुरक्षित है।
        </p>
        <p style={{ fontSize: 15, lineHeight: 1.6, margin: '0 0 20px', color: '#55665a' }}>
          Something went wrong. Please try again — your data is safe.
        </p>
        <button
          onClick={() => reset()}
          style={{ background: '#0b3d2a', color: '#fff', border: 0, borderRadius: 999, minHeight: 48, padding: '12px 28px', fontSize: 16, fontWeight: 600, cursor: 'pointer' }}
        >
          पुनः प्रयास · Try again
        </button>
      </div>
    </body></html>
  )
}
