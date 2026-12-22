import "../auth.css";

// Auth routes get the slim auth CSS entry (see ../auth.css).
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
