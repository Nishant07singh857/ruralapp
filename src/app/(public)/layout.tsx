import "./public.css";

// Public route group gets the slim public CSS entry (see public.css);
// the signed-in app shell imports the full globals.css itself.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
