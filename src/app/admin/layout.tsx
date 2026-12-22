import "../globals.css";
import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/api'
import { ADMIN_ROLES, homePathForRole } from '@/lib/routes'

// Server-side admin shell guard (audit item 24). The admin APIs were
// always server-blocked per-route, but the admin PAGE shell was only
// guarded client-side (AppShell), so the shell HTML/JS shipped to anyone
// who asked. This layout runs on the server before any admin page
// renders: the session cookie is verified the same way API routes verify
// it (getSession: JWT + DB re-check of active/role/tokenVersion, fail
// closed on DB error), and only ADMIN_ROLES may enter. Everyone else is
// redirected before the shell is served — no session to /login, a
// signed-in non-admin to their own role home. API role checks are
// unchanged and remain the real data boundary.
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies()
  const token = cookieStore.get('swasth-token')?.value
  const session = token
    ? await getSession(
        new Request('http://internal/admin', {
          headers: { cookie: `swasth-token=${token}` },
        }),
      )
    : null
  if (!session) redirect('/login?next=%2Fadmin')
  if (!(ADMIN_ROLES as readonly string[]).includes(session.role)) {
    redirect(homePathForRole(session.role))
  }
  return <>{children}</>
}
