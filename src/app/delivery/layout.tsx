import "../globals.css";

// Signed-in routes get the full app stylesheet; public/auth routes
// import their slim entries instead (Lighthouse LCP).
export default function AppSegmentLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
