'use client'
// Admin: registration requests verify & allow (pharmacy/doctor/lab/delivery).
import * as React from 'react'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

export function AdminVerifyQueue() {
  const [data, setData] = React.useState<any>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const load = React.useCallback(() => {
    setError(null)
    api.get<any>('/admin/registration-requests').then(setData)
      .catch((e: any) => setError(e?.message || 'Admin login required'))
  }, [])
  React.useEffect(() => { load() }, [load])
  const act = async (kind: string, id: string, status: string) => {
    const reason = status === 'REJECTED' ? window.prompt('Reason for rejection?') || '' : undefined
    if (status === 'REJECTED' && !reason) return
    setBusyId(id)
    try { await api.post('/admin/registration-requests', { kind, id, status, reason }); toast.success(status); load() }
    catch (e: any) { toast.error(e?.message || 'Failed') }
    finally { setBusyId(null) }
  }
  if (error) return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <p className="text-destructive">{error}</p>
      <button onClick={load} className="mt-4 rounded-lg border border-border px-4 py-2 font-medium">Retry</button>
    </main>
  )
  if (!data) return <main className="mx-auto max-w-4xl px-4 py-10">Loading… (admin login required)</main>
  const groups: [string, string, any[]][] = [['PHARMACY', 'Pharmacies', data.pharmacies], ['DOCTOR', 'Doctors', data.doctors], ['LAB', 'Labs', data.labs], ['DELIVERY', 'Delivery partners', data.delivery]]
  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-10">
      <h1 className="text-2xl font-bold">Registration requests — verify &amp; allow</h1>
      {groups.map(([kind, label, items]) => (
        <section key={kind}>
          <h2 className="mb-3 text-lg font-semibold">{label} ({items.length} pending)</h2>
          {items.length === 0 && <p className="text-sm text-muted-foreground">No pending requests.</p>}
          <div className="space-y-3">
            {items.map((i: any) => (
              <article key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                <div className="text-sm">
                  <p className="font-semibold">{i.name || i.user?.name} {i.specialty ? `· ${i.specialty}` : ''}</p>
                  <p className="text-muted-foreground">{i.user?.email || i.email} · {i.user?.phone || i.phone || ''} {i.city ? `· ${i.city}` : ''}</p>
                  <p className="text-muted-foreground">Licence: {i.drugLicenseNumber || i.licenseNumber || i.licenceNumber || i.registrationNumber || '—'}</p>
                </div>
                <div className="flex gap-2">
                  <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'APPROVED')} className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-60">Verify &amp; allow</button>
                  <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'REJECTED')} className="rounded-lg border border-border px-4 py-2 font-medium disabled:opacity-60">Reject</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </main>
  )
}
