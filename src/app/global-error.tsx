'use client'
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: 'system-ui,sans-serif', display:'flex', minHeight:'100dvh', alignItems:'center', justifyContent:'center', background:'#f7f8f1', color:'#12211a' }}>
      <div style={{ textAlign:'center', padding:24 }}>
        <h1 style={{ fontSize:22 }}>Something went wrong</h1>
        <p>Please try again. Your data is safe.</p>
        <button onClick={() => reset()} style={{ background:'#0b3d2a', color:'#fff', border:0, borderRadius:999, padding:'10px 22px', cursor:'pointer' }}>Try again</button>
      </div>
    </body></html>
  )
}
