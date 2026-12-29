'use client'
// Admin create-ID: admin banata hai ID kisi bhi role ki, temporary password
// ek hi baar dikhta hai (POST /api/v1/admin/users returns it once), user
// first login par apna password set karta hai (mustChangePassword gate).
// Shared by Admin Users page and the Verify-registrations page.
import * as React from 'react'
import { Eye, EyeOff, KeyRound, Loader2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
import { ALL_ROLES } from '@/lib/role-home'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { isValidIndianMobile, isValidPincode } from '@/components/app/common/validate'
import { Eyebrow } from '@/components/design/eyebrow'
import { Timeline } from '@/components/design/timeline'
import { ProgressRing } from '@/components/design/progress-ring'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { friendlyError } from '@/lib/friendly-error'

interface CreateIdResult {
  user: { id: string; name: string; email: string; phone?: string | null; role: string }
  temporaryPassword: string
  mustChangePassword: boolean
  note?: string
}

/** Extra profile fields worth asking for, per role (server defaults the rest). */
export function createIdFieldsForRole(role: string): {
  specialty: boolean; orgName: boolean; licence: boolean; cityPincode: boolean; vehicle: boolean
} {
  return {
    specialty: role === 'DOCTOR',
    orgName: role === 'PHARMACY_ADMIN' || role === 'LAB_ADMIN',
    licence: role === 'DOCTOR' || role === 'PHARMACY_ADMIN' || role === 'LAB_ADMIN',
    cityPincode: ['PATIENT', 'FAMILY_MEMBER', 'PHARMACY_ADMIN', 'LAB_ADMIN', 'ASHA_WORKER'].includes(role),
    vehicle: role === 'DELIVERY_PARTNER',
  }
}

/** Plain ADMIN cannot mint ADMIN/SUPER_ADMIN (server enforces; UI hides). */
export function creatableRolesFor(actorRole: string | null | undefined): string[] {
  if (actorRole === 'SUPER_ADMIN') return [...ALL_ROLES]
  if (actorRole === 'ADMIN') return ALL_ROLES.filter((r) => r !== 'ADMIN' && r !== 'SUPER_ADMIN')
  return []
}

const EMPTY = {
  name: '', email: '', phone: '', role: 'PATIENT',
  specialty: '', orgName: '', licenceNumber: '', city: '', pincode: '', vehicleType: '',
}

export function AdminCreateIdButton({ onCreated }: { onCreated?: () => void }) {
  const t = useT()
  const actorRole = useAppStore((s) => s.session?.role)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ ...EMPTY })
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<CreateIdResult | null>(null)
  // Temp password: masked until an explicit one-time reveal, auto-hidden
  // after 30s, never copied to the clipboard (HIGH 21).
  const [revealed, setRevealed] = React.useState(false)
  const [confirmText, setConfirmText] = React.useState('')
  const [reason, setReason] = React.useState('')
  const busyRef = React.useRef(false)
  const idemRef = React.useRef<string | null>(null)
  // Long form: draft survives accidental close (session only; the typed
  // confirm phrase is never stored). Cleared on success.
  React.useEffect(() => {
    if (!open || result) return
    try { sessionStorage.setItem('admin-create-id-draft', JSON.stringify({ form, reason })) } catch { /* ignore */ }
  }, [open, result, form, reason])
  const openWithDraft = () => {
    reset()
    try {
      const raw = sessionStorage.getItem('admin-create-id-draft')
      if (raw) {
        const d = JSON.parse(raw)
        if (d?.form && typeof d.form === 'object') {
          const merged = { ...EMPTY, ...d.form }
          if (!roles.includes(merged.role)) merged.role = roles[0] || 'PATIENT'
          setForm(merged)
          setReason(typeof d.reason === 'string' ? d.reason : '')
        }
      }
    } catch { /* ignore */ }
    setOpen(true)
  }
  const privileged = form.role === 'ADMIN' || form.role === 'SUPER_ADMIN'
  React.useEffect(() => {
    if (!revealed) return
    const id = setTimeout(() => setRevealed(false), 30_000)
    return () => clearTimeout(id)
  }, [revealed])

  const roles = creatableRolesFor(actorRole)
  if (roles.length === 0) return null
  const fields = createIdFieldsForRole(form.role)
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const clearDraft = () => { try { sessionStorage.removeItem('admin-create-id-draft') } catch { /* ignore */ } }
  const reset = () => {
    setForm({ ...EMPTY })
    setError(null)
    setResult(null)
    setRevealed(false)
    setConfirmText('')
    setReason('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busyRef.current) return
    setError(null)
    if (form.name.trim().length < 2) { setError(t('adm.createId.name')); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError(t('adm.createId.email')); return }
    if (fields.orgName && form.orgName.trim().length < 2) { setError(t('adm.createId.orgName')); return }
    if (fields.specialty && form.specialty.trim().length < 2) { setError(t('adm.createId.specialty')); return }
    if (form.phone.trim() && !isValidIndianMobile(form.phone)) { setError(t('adm.createId.phone')); return }
    if (fields.cityPincode && form.pincode.trim() && !isValidPincode(form.pincode)) { setError(t('adm.createId.pincode')); return }
    if (fields.licence && form.licenceNumber.trim().length < 4) { setError(t('adm.createId.licence')); return }
    busyRef.current = true
    setBusy(true)
    try {
      const body: Record<string, string> = {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        role: form.role,
      }
      const optional: [keyof typeof EMPTY, boolean][] = [
        ['phone', true], ['specialty', fields.specialty], ['orgName', fields.orgName],
        ['licenceNumber', fields.licence], ['city', fields.cityPincode],
        ['pincode', fields.cityPincode], ['vehicleType', fields.vehicle],
      ]
      for (const [k, show] of optional) {
        if (show && form[k].trim()) body[k] = form[k].trim()
      }
      // Stable key across retries of the same attempt: a double tap or
      // network retry can never mint two IDs.
      body.idempotencyKey = (idemRef.current ??= `create-id:${crypto.randomUUID()}`)
      if (privileged) {
        body.confirmText = confirmText.trim()
        body.reason = reason.trim()
      }
      const res = await api.post<CreateIdResult>('/admin/users', body)
      if (!res?.user || !res.temporaryPassword) throw new Error(t('adm.createId.failed'))
      idemRef.current = null
      clearDraft()
      setResult(res)
      toast.success(t('adm.createId.success'))
      onCreated?.()
    } catch (err: any) {
      // ACCOUNT_EXISTS / MFA step-up / forbidden all arrive with a clear
      // server message — show it verbatim inside the dialog.
      setError(friendlyError(err, t('adm.createId.failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const textField = (
    key: keyof typeof EMPTY, label: string,
    opts: { type?: string; required?: boolean; autoComplete?: string; inputMode?: 'tel' | 'numeric' | 'email' } = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`create-id-${key}`}>{label}{opts.required ? ' *' : ''}</Label>
      <Input
        id={`create-id-${key}`}
        type={opts.type || 'text'}
        value={form[key]}
        onChange={set(key)}
        required={opts.required}
        autoComplete={opts.autoComplete}
        inputMode={opts.inputMode}
        maxLength={key === 'pincode' ? 6 : key === 'phone' ? 15 : 120}
        disabled={busy}
        className="text-base"
      />
    </div>
  )

  return (
    <>
      <Button arrowChip onClick={openWithDraft}>
        <UserPlus className="h-4 w-4" aria-hidden />
        {t('adm.createId.button')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (busyRef.current) return; setOpen(o); if (!o) reset() }}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-lg">
          <LocalizedDialogClose />
          <DialogHeader>
            <Eyebrow>{t('admin4.createId.eyebrow')}</Eyebrow>
            <DialogTitle className="flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
              <UserPlus className="h-5 w-5 text-sw-olive" aria-hidden />
              {result ? t('adm.createId.successTitle') : t('adm.createId.title')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {result ? t('adm.createId.tempNote') : t('adm.createId.subtitle')}
            </DialogDescription>
          </DialogHeader>
          <Timeline
            orientation="horizontal"
            steps={[
              { label: t('admin6.createId.stepDetails'), state: result ? 'done' : 'current' },
              { label: t('admin6.createId.stepConfirm'), state: result ? 'done' : privileged ? 'current' : 'todo' },
              { label: t('admin6.createId.stepDone'), state: result ? 'current' : 'todo' },
            ]}
          />

          {result ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4 rounded-card border border-sw-hairline bg-sw-mint p-4 text-base">
                <ProgressRing value={100} size={64} stroke={8} label="✓" />
                <div className="min-w-0">
                <p className="font-bold text-sw-forest">{result.user.name}</p>
                <p className="mt-0.5 break-words text-sw-muted">
                  {result.user.email}{result.user.phone ? ` · ${formatPhoneIN(result.user.phone)}` : ''} · {t(`role.${result.user.role}`) || result.user.role}
                </p>
                </div>
              </div>
              <div>
                <p className="text-sm font-bold uppercase tracking-wide text-sw-muted">
                  {t('adm.createId.tempLabel')}
                </p>
                <div className="mt-1.5 flex items-stretch gap-2">
                  <code className="flex min-h-14 min-w-0 flex-1 items-center break-all rounded-full border border-sw-hairline bg-sw-card px-5 font-mono text-base font-bold tracking-wide">
                    {revealed ? result.temporaryPassword : '••••••••••••••••'}
                  </code>
                  <Button type="button" variant="outline" onClick={() => setRevealed((v) => !v)} className="min-h-14 shrink-0" aria-label={t('adm.sensitive.revealOnce')} aria-pressed={revealed}>
                    {revealed ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                    <span className="hidden sm:inline">{t('adm.sensitive.revealOnce')}</span>
                  </Button>
                </div>
                <p className="mt-2 flex items-start gap-1.5 text-sm leading-relaxed text-sw-muted">
                  <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  {t('adm.createId.firstLoginNote')}
                </p>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => { clearDraft(); reset() }} className="min-h-12 rounded-full">
                  {t('adm.createId.another')}
                </Button>
                <Button onClick={() => { setOpen(false); reset() }} className="min-h-12 rounded-full">
                  {t('adm.createId.done')}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="create-id-role">{t('adm.createId.role')} *</Label>
                <Select value={form.role} onValueChange={(role) => setForm((f) => ({ ...f, role }))}>
                  <SelectTrigger id="create-id-role" className="w-full rounded-full bg-sw-card px-5 text-base" aria-label={t('adm.createId.role')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((r) => (
                      <SelectItem key={r} value={r}>{t(`role.${r}`) || r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {actorRole === 'ADMIN' && (
                  <p className="text-sm text-sw-muted">{t('adm.createId.adminOnlyNote')}</p>
                )}
              </div>
              {textField('name', t('adm.createId.name'), { required: true, autoComplete: 'name' })}
              {textField('email', t('adm.createId.email'), { required: true, type: 'email', autoComplete: 'email', inputMode: 'email' })}
              {textField('phone', t('adm.createId.phone'), { type: 'tel', autoComplete: 'tel', inputMode: 'tel' })}
              {fields.orgName && textField('orgName', t('adm.createId.orgName'))}
              {fields.specialty && textField('specialty', t('adm.createId.specialty'))}
              {fields.licence && textField('licenceNumber', t('adm.createId.licence'), { required: true })}
              {fields.vehicle && textField('vehicleType', t('adm.createId.vehicle'))}
              {fields.cityPincode && (
                <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
                  {textField('city', t('adm.createId.city'))}
                  {textField('pincode', t('adm.createId.pincode'), { inputMode: 'numeric' })}
                </div>
              )}
              {privileged && (
                <div className="space-y-3 rounded-card border border-sw-hairline bg-sw-sage p-4">
                  <p className="text-base leading-relaxed text-sw-ink">{t('adm.sensitive.privilegedNote')}</p>
                  <div className="space-y-1.5">
                    <Label htmlFor="create-id-reason">{t('adm.sensitive.reason')} *</Label>
                    <Input id="create-id-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={8} className="text-base" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="create-id-confirm">{t('adm.sensitive.typeToConfirm', { phrase: 'CREATE PRIVILEGED ID' })} *</Label>
                    <Input id="create-id-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} required autoComplete="off" className="text-base" />
                  </div>
                </div>
              )}
              <DialogFooter className="sticky bottom-0 z-10 -mx-4 -mb-4 gap-2 border-t border-sw-hairline bg-card px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)} className="min-h-12 rounded-full">
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={busy || (privileged && (confirmText.trim() !== 'CREATE PRIVILEGED ID' || reason.trim().length < 8))} className="min-h-12 rounded-full font-bold">
                  {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
                  {busy ? t('adm.createId.creating') : t('adm.createId.submit')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
