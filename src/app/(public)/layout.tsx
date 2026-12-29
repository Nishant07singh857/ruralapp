import "./public.css";
import { PublicFooter, PublicHeader } from "./public-chrome";
import { InitialLangProvider } from "@/components/app/common/use-t";
import { initialLangFromCookie } from "@/lib/i18n/server-lang";

// Public route group gets the slim public CSS entry (see public.css);
// the signed-in app shell imports the full globals.css itself.
// Header/footer live HERE, not in each page: one persistent chrome
// across public navigations (no header remount/flash, language
// selector always mounted signed-out) and the route loading skeleton
// renders inside <main> with header/footer already on screen.
// InitialLangProvider: an explicit Hindi choice (swasth-lang cookie)
// server-renders the chrome in Hindi — no English flash (fix round 4);
// no cookie keeps the English default.
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const initial = await initialLangFromCookie();
  return (
    <InitialLangProvider lang={initial.lang} dict={initial.dict}>
      <div className="relative flex min-h-dvh flex-col bg-sw-cream text-sw-ink">
        <PublicHeader />
        <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
          {children}
        </main>
        <PublicFooter />
        {/* Phone bottom-nav clearance so the footer end is never
            covered (footer design itself untouched). */}
        <div aria-hidden className="h-[calc(4.75rem+env(safe-area-inset-bottom))] shrink-0 lg:hidden" />
      </div>
    </InitialLangProvider>
  );
}
