import "./public.css";
import { PublicFooter, PublicHeader } from "./public-chrome";

// Public route group gets the slim public CSS entry (see public.css);
// the signed-in app shell imports the full globals.css itself.
// Header/footer live HERE, not in each page: one persistent chrome
// across public navigations (no header remount/flash, language
// selector always mounted signed-out) and the route loading skeleton
// renders inside <main> with header/footer already on screen.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col bg-sw-cream text-sw-ink">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}
