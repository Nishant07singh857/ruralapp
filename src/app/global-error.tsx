'use client'
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: 'system-ui,sans-serif', display:'flex', minHeight:'100dvh', alignItems:'center', justifyContent:'center', background:'#faf7f0', color:'#0a2e3a' }}>
      <div style={{ textAlign:'center', padding:24 }}>
        <h1 style={{ fontSize:22 }}>Something went wrong</h1>
        <p>Please try again. Your data is safe.</p>
        <button onClick={() => reset()} style={{ background:'#0e7c6b', color:'#fff', border:0, borderRadius:999, padding:'10px 22px', cursor:'pointer' }}>Try again</button>
      </div>
    </body></html>
  )
}
