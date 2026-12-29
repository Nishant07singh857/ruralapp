'use client'
// Partner apply form (/partner-apply, owner rule 2026-12-21) —
// FemTech/Lunara exact: pastel gradient + glass card, centred
// headline, labels above pill inputs, black pill primary. Pharmacy /
// Doctor / Lab / Delivery / ASHA fill this form (linked from the
// homepage partner section) and wait in pending verification —
// account activates only after admin approval, then they log in on
// the one universal login screen (enforced by
// /auth/register-request: active=false + PENDING). Patients never
// come here: /register is patient-only.
// Voice toggle stays in the top header (AuthHeader); no language selector;
// form first on mobile (order-1, pb-36 mic clearance), quiet panel
// beside it on desktop (lg:order-1 / card lg:order-2). Logic intact.
import * as React from 'react'
import Link from 'next/link'
import { Pill, Stethoscope, FlaskConical, Truck, HeartPulse, ShieldCheck, Loader2, Volume2, ArrowRight, Check, ChevronDown, Eye, EyeOff } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthCardHead, AuthBackdrop, AuthLegalLine, AuthSidePanel, useAuthTitle, PasswordStrength, SuccessMark, authPrimaryCls, authCardWideCls, authMainCls, authPageCls } from '@/components/app/auth/auth-chrome'
import { Timeline } from '@/components/design/timeline'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'
import { friendlyError } from '@/lib/friendly-error'
import { isPasswordPolicyOk } from '@/lib/password-policy'
import { useAshaPanelEnabled } from '@/components/app/common/panel-config'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'ASHA', icon: HeartPulse, key: 'reg.role.asha', hue: 'bg-sw-mint text-sw-forest' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-12 w-full min-w-0 rounded-[0.75rem] border border-input bg-white px-4 dark:bg-[#0d2f2a] dark:text-[var(--sw-cream)] py-2.5 text-base text-sw-ink outline-none transition duration-200 ease-out placeholder:text-sw-muted hover:border-sw-olive/40 focus:border-sw-olive focus:shadow-[0_0_0_4px_rgba(138,100,20,0.18),0_14px_28px_-20px_rgba(11,59,54,0.55)]'

const AUTOCOMPLETE: Record<string, string> = {
  name: 'name', phone: 'tel', email: 'email', password: 'new-password',
  orgName: 'organization', address: 'street-address', city: 'address-level2', village: 'address-level2', pincode: 'postal-code',
}
const INPUT_MODE: Record<string, React.HTMLAttributes<HTMLInputElement>['inputMode']> = {
  phone: 'tel', pincode: 'numeric', email: 'email', licenceExpiryDate: 'numeric',
}

// Module-level (NOT defined inside the screen): an inner component type is
// recreated every render, remounting inputs and dropping focus per keystroke.
function Field({ k, label, type = 'text', required = false, value, onChange, onBlur, hint, pattern, placeholder, multiline = false, showLabel, hideLabel, error }: {
  k: string; label: string; type?: string; required?: boolean; value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  onBlur?: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  hint?: string; pattern?: string; placeholder?: string; multiline?: boolean
  showLabel?: string; hideLabel?: string; error?: string
}) {
  const [show, setShow] = React.useState(false)
  const isPassword = type === 'password'
  return (
    <label className="block text-sm font-bold text-sw-ink">{label}
      {/* NBSP: the asterisk wraps with the last label word, never
          orphans onto its own line (licence label, re-audit 5). */}
      {required ? <span aria-hidden className="text-sw-olive">{'\u00a0'}*</span> : null}
      <span className="relative mt-1.5 block">
        {multiline ? (
          <textarea
            id={`partner-${k}`}
            className={`${INPUT_CLS} min-h-[5.5rem] resize-y rounded-[0.75rem] font-normal leading-relaxed`}
            required={required}
            rows={3}
            aria-invalid={error ? true : undefined}
            aria-describedby={[error ? `partner-${k}-error` : null, hint ? `partner-${k}-hint` : null].filter(Boolean).join(' ') || undefined}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            autoComplete={AUTOCOMPLETE[k] ?? 'off'}
            placeholder={placeholder}
          />
        ) : (
        <input
          id={`partner-${k}`}
          className={`${INPUT_CLS} font-normal ${isPassword ? 'pe-14' : ''}`}
          type={isPassword && show ? 'text' : type}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `partner-${k}-error` : null, hint ? `partner-${k}-hint` : null].filter(Boolean).join(' ') || undefined}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          autoComplete={AUTOCOMPLETE[k] ?? 'off'}
          min={type === 'date' ? new Date(Date.now() + 86400000).toISOString().slice(0, 10) : undefined}
          inputMode={type === 'date' ? undefined : INPUT_MODE[k]}
          pattern={pattern}
          placeholder={placeholder}
        />
        )}
        {isPassword ? (
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? hideLabel : showLabel}
            className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
          </button>
        ) : null}
      </span>
      {isPassword ? <PasswordStrength password={value} /> : null}
      {hint && <span id={`partner-${k}-hint`} className="mt-2 block text-sm font-normal leading-relaxed text-sw-muted">{hint}</span>}
      {error ? <span id={`partner-${k}-error`} role="alert" className="mt-2 block text-base font-semibold text-destructive">{error}</span> : null}
    </label>
  )
}

/** "31122028" / "31/12/2028" -> "31/12/2028" while typing. */
function formatDdMmYyyy(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
}

/** Strict DD/MM/YYYY -> ISO yyyy-mm-dd (the payload the server has
 *  always received from the native date input), or null when the
 *  date is not real, not in the future, or implausibly far away. */
function parseDdMmYyyy(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim())
  if (!m) return null
  const [, dd, mm, yyyy] = m
  const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd))
  if (date.getDate() !== Number(dd) || date.getMonth() !== Number(mm) - 1 || date.getFullYear() !== Number(yyyy)) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const max = new Date(today); max.setFullYear(max.getFullYear() + 30)
  if (date <= today || date > max) return null
  return `${yyyy}-${mm}-${dd}`
}

export function RegisterRequestScreen({ initialRole }: { initialRole?: string | null } = {}) {
  const t = useT()
  // New strings pending i18n packs: English fallback, never raw key.
  const tx = (key: string, fallback: string) => {
    const v = t(key)
    return v === key ? fallback : v
  }
  const lang = useAppStore((s) => s.lang) as string
  // Generic entry preselects nothing (re-audit): a doctor landing on
  // /partner-apply should not find Pharmacy already chosen. Only an
  // explicit ?role= link preselects.
  // Server-resolved ?role= (fix round 4): the explicit role is
  // selected on first paint, not ~4s later after an effect reads
  // the URL. Generic entry still preselects nothing.
  const [role, setRole] = React.useState<RoleId | null>(() =>
    ROLES.some((x) => x.id === initialRole?.toUpperCase()) ? (initialRole!.toUpperCase() as RoleId) : null,
  )
  const [done, setDone] = React.useState(false)
  const ashaPanel = useAshaPanelEnabled()
  const visibleRoles = ROLES.filter((r) => r.id !== 'ASHA' || ashaPanel.enabled)
  useAuthTitle(t('reg.title'))
  // Steps visible by default (live audit: hidden behind a toggle
  // read as no guidance); still collapsible for repeat visitors.
  const [helpOpen, setHelpOpen] = React.useState(true)
  const [loading, setLoading] = React.useState(false)
  const [f, setF] = React.useState<Record<string, string>>({})
  // In-app navigation to /partner-apply?role=… (no server payload):
  // sync from the URL once on mount as a fallback.
  React.useEffect(() => {
    if (initialRole) return
    const r = new URLSearchParams(window.location.search).get('role')?.toUpperCase()
    if (ROLES.some((x) => x.id === r)) setRole(r as RoleId)
  }, [initialRole])
  // Inline, field-wired errors (audit A-10) — never toast-only.
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const ROLE_FIELDS: Record<RoleId, string[]> = {
    PHARMACY: ['name', 'phone', 'email', 'password', 'orgName', 'licenceNumber', 'licenceExpiryDate', 'licenceDocumentUrl', 'city', 'pincode', 'address'],
    DOCTOR: ['name', 'phone', 'email', 'password', 'specialty', 'qualification', 'licenceNumber', 'licenceExpiryDate', 'licenceDocumentUrl', 'city', 'pincode'],
    LAB: ['name', 'phone', 'email', 'password', 'orgName', 'licenceNumber', 'licenceExpiryDate', 'licenceDocumentUrl', 'city', 'pincode', 'address'],
    DELIVERY: ['name', 'phone', 'email', 'password', 'vehicleType', 'city', 'pincode'],
    ASHA: ['name', 'phone', 'email', 'password', 'village', 'pincode'],
  }
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // Licence expiry is typed DD/MM/YYYY (Indian order, never the
    // browser-locale mm/dd/yyyy of a native date input): auto-slash
    // while typing, converted to ISO only in the submit payload.
    const raw = e.target.value
    const iso = k === 'licenceExpiryDate' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null
    const value = iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : k === 'licenceExpiryDate' ? formatDdMmYyyy(raw) : raw
    setF((prev) => ({ ...prev, [k]: value }))
    setErrors((prev) => (prev[k] ? { ...prev, [k]: '' } : prev))
  }
  // Inline validation on blur for the fields with a format rule.
  const blurValidate = (k: string) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value.trim()
    if (!v) return
    let msg = ''
    if (k === 'phone' && !/^(\+91[\s-]?)?[6-9]\d{9}$/.test(v.replace(/[\s-]/g, ''))) msg = t('auth.phoneInvalid')
    if (k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) msg = t('login.emailInvalid')
    if (k === 'pincode' && !/^[1-9]\d{5}$/.test(v)) msg = t('auth.pinInvalid')
    if (k === 'password' && !isPasswordPolicyOk(e.target.value)) msg = t('auth.pwRule')
    if (k === 'licenceExpiryDate' && !parseDdMmYyyy(f.licenceExpiryDate || '') && !/^\d{4}-\d{2}-\d{2}$/.test(v)) msg = t('reg.expiryInvalid')
    if (msg) setErrors((prev) => ({ ...prev, [k]: msg }))
  }
  const PLACEHOLDERS: Record<string, string> = {
    name: t('auth.ph.name'), phone: t('auth.ph.phone'), email: 'you@example.com',
    orgName: t('auth.ph.org'), licenceNumber: t('auth.ph.licence'),
    licenceExpiryDate: 'DD/MM/YYYY', specialty: t('auth.ph.specialty'),
    qualification: t('auth.ph.qualification'), vehicleType: t('auth.ph.vehicle'),
    village: t('auth.ph.village'), city: t('auth.ph.city'),
    pincode: t('auth.ph.pincode'), address: t('auth.ph.address'),
  }
  const field = (k: string, label: string, opts: { type?: string; required?: boolean; hint?: string; pattern?: string; multiline?: boolean } = {}) => {
    // Licence expiry uses the native date picker (report §4: no
    // hand-typing DD/MM/YYYY); state stays DD/MM/YYYY so validation
    // and the ISO payload conversion are unchanged.
    const isExpiry = k === 'licenceExpiryDate'
    const expiryIso = isExpiry ? parseDdMmYyyy(f[k] || '') ?? '' : ''
    return (
      <Field key={k} k={k} label={label} type={isExpiry ? 'date' : opts.type} required={opts.required} hint={opts.hint} pattern={opts.pattern} multiline={opts.multiline} placeholder={PLACEHOLDERS[k]} value={isExpiry ? expiryIso : f[k] || ''} onChange={set(k)} onBlur={blurValidate(k)} error={errors[k] || undefined} showLabel={t('pubv2.showPassword')} hideLabel={t('pubv2.hidePassword')} />
    )
  }
  const requiredKeys = role ? ROLE_FIELDS[role] : []
  const filledCount = requiredKeys.filter((k) => (f[k] || '').trim()).length
  const [declared, setDeclared] = React.useState(false)
  const [draftRestored, setDraftRestored] = React.useState(false)
  // Draft on this device only (report §4): a half-filled partner
  // form survives an accidental refresh. Password is NEVER saved.
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem('swasth-partner-draft')
      if (!raw) return
      const draft = JSON.parse(raw) as { role?: string; f?: Record<string, string> }
      if (draft.f && Object.keys(draft.f).length > 0) {
        setF((prev) => ({ ...draft.f, ...prev }))
        setDraftRestored(true)
      }
      if (!initialRole && draft.role && ROLES.some((x) => x.id === draft.role)) {
        setRole((prev) => prev ?? (draft.role as RoleId))
      }
    } catch { /* storage unavailable: form still works */ }
  }, [])
  React.useEffect(() => {
    try {
      const { password: _pw, licenceDocumentUrl: _doc, ...safe } = f
      if (Object.values(safe).some((v) => v?.trim())) {
        sessionStorage.setItem('swasth-partner-draft', JSON.stringify({ role, f: safe }))
      }
    } catch { /* ignore */ }
  }, [f, role])
  const [licenceFileName, setLicenceFileName] = React.useState('')
  const [uploadingLicence, setUploadingLicence] = React.useState(false)
  const uploadLicence = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 10 * 1024 * 1024 || !(file.type === 'application/pdf' || file.type.startsWith('image/'))) {
      setErrors((prev) => ({ ...prev, licenceDocument: t('reg.licenceUploadFailed') }))
      return
    }
    setUploadingLicence(true)
    try {
      const body = new FormData()
      body.append('file', file)
      const res = await fetch('/api/v1/uploads/licence-application', { method: 'POST', body })
      const data = (await res.json().catch(() => null)) as { documentUrl?: string } | null
      if (!res.ok || !data?.documentUrl) throw new Error('upload failed')
      setF((prev) => ({ ...prev, licenceDocumentUrl: data.documentUrl as string }))
      setLicenceFileName(file.name)
      setErrors((prev) => ({ ...prev, licenceDocument: '' }))
      toast.success(t('reg.licenceUploaded'))
    } catch {
      setErrors((prev) => ({ ...prev, licenceDocument: t('reg.licenceUploadFailed') }))
    } finally {
      setUploadingLicence(false)
    }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (!role) {
      setFormError(t('reg.roleAria'))
      document.getElementById('partner-role-grid')?.focus()
      return
    }
    // Licence evidence is required for pharmacy/doctor/lab (server
    // fails closed without number+future expiry+document); delivery
    // and ASHA have no licence and must not send stale/empty fields.
    // Only this role's fields go to the server — switching role mid-form
    // must not leak the previous role's answers into the application.
    // Client validation mirrors the server rules; every failure is
    // inline under its field with aria wiring (audit A-10).
    const next: Record<string, string> = {}
    for (const k of ROLE_FIELDS[role]) {
      if (k === 'licenceDocumentUrl') continue
      if (!(f[k] || '').trim()) next[k] = t('auth.fieldRequired')
    }
    if (!next.phone && !/^(\+91[\s-]?)?[6-9]\d{9}$/.test((f.phone || '').trim().replace(/[\s-]/g, ''))) next.phone = t('auth.phoneInvalid')
    if (!next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((f.email || '').trim())) next.email = t('login.emailInvalid')
    if (!next.pincode && !/^[1-9]\d{5}$/.test((f.pincode || '').trim())) next.pincode = t('auth.pinInvalid')
    // Unified password policy (8+ chars, letter + number).
    if (!isPasswordPolicyOk(f.password || '')) next.password = t('auth.pwRule')
    if (ROLE_FIELDS[role].includes('licenceExpiryDate') && !next.licenceExpiryDate && !parseDdMmYyyy(f.licenceExpiryDate || '')) next.licenceExpiryDate = t('reg.expiryInvalid')
    if ((role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && !f.licenceDocumentUrl) {
      next.licenceDocument = t('reg.licenceUpload')
    }
    if (!declared) next.declared = tx('reg.declarationRequired', 'Please confirm the declaration to continue.')
    setErrors(next)
    if (Object.keys(next).length > 0) {
      const first = Object.keys(next)[0]
      document.getElementById(first === 'licenceDocument' ? 'partner-licence-file' : first === 'declared' ? 'partner-declaration' : `partner-${first}`)?.focus()
      return
    }
    setLoading(true)
    const payload: Record<string, string> = { role }
    for (const k of ROLE_FIELDS[role]) {
      // Password is sent verbatim (spaces are significant); other
      // fields are trimmed.
      if (k === 'password') { if (f[k]) payload[k] = f[k] }
      else if (k === 'licenceExpiryDate') { const iso = parseDdMmYyyy(f[k] || ''); if (iso) payload[k] = iso }
      else if (f[k]?.trim()) payload[k] = f[k].trim()
    }
    // ASHA works her own village: send it as village AND city so the
    // admin queue and older city-based views both show where she is.
    if (role === 'ASHA') { payload.village = (f.village || '').trim(); payload.city = payload.village }
    try { await api.post('/auth/register-request', payload); try { sessionStorage.removeItem('swasth-partner-draft') } catch { /* ignore */ } setDone(true) }
    catch (err: any) { setFormError(friendlyError(err, t('panel.failed'))) } finally { setLoading(false) }
  }
  const steps = t('reg.steps').split('·').map((s) => s.trim()).filter(Boolean)

  return (
    <div className={authPageCls}>
      <AuthBackdrop />
      <AuthHeader />
      <main id="main-content" tabIndex={-1} className={`${authMainCls} outline-none lg:items-start`}>
        {/* Apply card — first on mobile, right on desktop. */}
        <section
          className={`order-1 lg:order-2 ${authCardWideCls}`}
          aria-label={t('reg.title')}
        >
          {done ? (
            <div className="py-4 text-center sm:py-6">
              <SuccessMark />
              <h1 className="sw-home-title mt-3 text-[1.375rem] font-semibold tracking-[-0.015em] text-sw-ink sm:text-2xl">{t('reg.done.t')}</h1>
              <p className="mx-auto mt-2.5 max-w-md text-base leading-relaxed text-sw-muted">{role === 'ASHA' || role === 'DELIVERY' ? t('reg.done.asha') : t('reg.done.d')}</p>
              <div className="mx-auto mt-6 max-w-md rounded-sheet bg-white/70 dark:bg-white/10 p-5 text-start sm:p-6">
                <p className="text-sm font-bold uppercase tracking-[0.14em] text-sw-olive">{t('auth6.reg.next')}</p>
                <div className="mt-4">
                  <Timeline steps={steps.map((label, i) => ({ label: label.replace(/^\d+\.\s*/, ''), state: i === 0 ? 'done' : i === 1 ? 'current' : 'todo' }))} />
                </div>
              </div>
              <Link href="/login" className="pressable mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-ink px-8 py-3 text-base font-bold text-white shadow-[0_20px_36px_-20px_rgba(16,32,27,0.75)] outline-none transition duration-200 ease-out hover:-translate-y-px focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">{t('reg.login')} <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden /></Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-4">
              <AuthCardHead title={t('reg.title')} subtitle={t('reg.sub')} />
              {/* How-to-register lives in one small help option, not
                  above the form (owner rule 2026-12-21). */}
              <div className="-mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setHelpOpen((v) => !v)}
                  aria-expanded={helpOpen}
                  className="pressable flex min-h-12 items-center gap-1 rounded-full px-3 text-sm font-semibold text-sw-forest outline-none transition duration-200 ease-out hover:bg-white/80 dark:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                >
                  {t('reg.howTo')}
                  <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${helpOpen ? 'rotate-180' : ''}`} aria-hidden />
                </button>
              </div>
              {helpOpen && (
                <div className="rounded-sheet bg-white/70 dark:bg-white/10 px-5 py-4">
                  <ol className="flex flex-col gap-2.5">
                    {steps.map((stepLabel, i) => (
                      <li key={stepLabel} className="flex items-center gap-2.5">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${i === 0 ? 'bg-sw-forest text-sw-lime' : 'bg-sw-lime text-sw-forest'}`} aria-hidden>{i + 1}</span>
                        <span className="text-sm font-semibold leading-snug text-sw-ink">{stepLabel.replace(/^\d+\.\s*/, '')}</span>
                      </li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={() => speak(t('reg.guide'), lang)}
                    className="pressable mt-3 flex min-h-12 items-center gap-1.5 rounded-full bg-white/80 dark:bg-white/10 px-4 text-sm font-semibold text-sw-forest outline-none transition duration-200 ease-out hover:bg-white dark:hover:bg-white/20 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  >
                    <Volume2 className="h-5 w-5 shrink-0" aria-hidden /> {t('reg.listenGuide')}
                  </button>
                </div>
              )}

              <div id="partner-role-grid" tabIndex={-1} className="grid grid-cols-2 gap-2.5 outline-none min-[420px]:grid-cols-3" role="group" aria-label={t('reg.roleAria')}>
                {visibleRoles.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRole(r.id)}
                    aria-pressed={role === r.id}
                    className={`pressable relative flex min-h-[4.5rem] flex-col items-center justify-center gap-2 rounded-sheet border px-2 py-3 text-base font-bold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${role === r.id ? '-translate-y-0.5 border-sw-ink bg-white text-sw-ink shadow-[0_20px_36px_-24px_rgba(11,59,54,0.65)] ring-2 ring-sw-ink' : 'border-input bg-white/60 dark:bg-white/10 text-sw-muted hover:-translate-y-0.5 hover:bg-white dark:hover:bg-white/20 hover:text-sw-ink'}`}
                  >
                    {role === r.id && <span className="absolute end-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-sw-forest text-sw-lime" aria-hidden><Check className="h-3.5 w-3.5" /></span>}
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full ${r.hue}`}>
                      <r.icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="leading-tight">{t(r.key)}</span>
                  </button>
                ))}
              </div>
              {/* No verification tile here: card subtitle + rail title
                  already state it (trust claims max 2, re-audit 5). */}
              {!role ? (
                <p role="status" className="rounded-sheet border border-dashed border-input px-5 py-4 text-center text-base font-semibold leading-relaxed text-sw-muted">
                  {t('reg.roleAria')}
                </p>
              ) : null}
              {role ? (<>
              {/* Honest progress: required details filled for this role. */}
              <div>
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-semibold text-sw-muted">
                  <span>{t('reg.progress', { done: filledCount, total: requiredKeys.length })}</span>
                  <span>{t('auth.requiredNote')}</span>
                </p>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={requiredKeys.length}
                  aria-valuenow={filledCount}
                  aria-label={t('reg.progress', { done: filledCount, total: requiredKeys.length })}
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-sw-hairline/70"
                >
                  <div className="h-full rounded-full bg-sw-olive transition-[width] duration-300 ease-out" style={{ width: `${Math.round((filledCount / requiredKeys.length) * 100)}%` }} />
                </div>
              </div>
              {draftRestored ? (
                <p role="status" className="text-sm font-semibold leading-relaxed text-sw-muted">
                  {tx('reg.draftRestored', 'Your earlier answers were restored from this device. Your password is never saved — please type it again.')}
                </p>
              ) : null}

              <fieldset className="space-y-3">
                <legend className="flex items-center gap-2 text-base font-bold text-sw-forest">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sw-forest text-sm font-bold text-sw-lime" aria-hidden>1</span>
                  {t('reg.section.account')}
                </legend>
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  {field('name', t('reg.name'), { required: true })}
                  {field('phone', t('reg.phone'), { type: 'tel', required: true, pattern: '[0-9+ -]{10,15}' })}
                  {field('email', t('reg.email'), { required: true, type: 'email' })}
                  {field('password', t('reg.password'), { required: true, type: 'password', hint: t('reg.passwordHint') })}
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="flex items-center gap-2 text-base font-bold text-sw-forest">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sw-forest text-sm font-bold text-sw-lime" aria-hidden>2</span>
                  {t('reg.section.work')}
                </legend>
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  {(role === 'PHARMACY' || role === 'LAB') && field('orgName', t('reg.org'), { required: true })}
                  {role === 'DOCTOR' && <>{field('specialty', t('reg.specialty'), { required: true })}{field('qualification', t('reg.qualification'), { required: true })}</>}
                  {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && field('licenceNumber', t('reg.licence'), { required: true })}
                  {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && field('licenceExpiryDate', t('reg.licenceExpiry'), { required: true, hint: tx('reg.expiryPickerHint', 'Pick the expiry date printed on your licence — it must be a future date.') })}
                  {role === 'DELIVERY' && field('vehicleType', t('reg.vehicle'), { required: true })}
                  {role === 'ASHA' ? field('village', t('reg.village'), { required: true }) : field('city', t('reg.city'), { required: true })}
                  {field('pincode', t('reg.pincode'), { required: true, pattern: '[1-9][0-9]{5}' })}
                </div>
              </fieldset>

              {(role === 'PHARMACY' || role === 'LAB' || role === 'DOCTOR') && (
                <fieldset className="space-y-3">
                  <legend className="flex items-center gap-2 text-base font-bold text-sw-forest">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sw-forest text-sm font-bold text-sw-lime" aria-hidden>3</span>
                    {t('reg.section.finish')}
                  </legend>
                  <div className="space-y-3 pt-1">
                    {(role === 'PHARMACY' || role === 'LAB') && field('address', t('reg.address'), { required: true, multiline: true })}
                    {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && (
                  <div className="text-sm font-bold text-sw-ink">
                    <span>{t('reg.licenceDocument')}<span aria-hidden className="text-sw-olive">{'\u00a0'}*</span></span>
                    <label className="pressable mt-1.5 flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[0.75rem] border border-dashed border-sw-olive/60 bg-white px-4 py-2.5 text-base font-semibold text-sw-forest outline-none transition hover:bg-sw-mint focus-within:ring-[3px] focus-within:ring-sw-olive/50 dark:bg-white/10 dark:hover:bg-white/20">
                      {uploadingLicence ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ShieldCheck className="h-5 w-5" aria-hidden />}
                      <span className={`min-w-0 text-center leading-snug ${licenceFileName ? 'break-all' : 'break-words'}`}>
                        {uploadingLicence ? t('reg.licenceUploading') : licenceFileName ? `${t('reg.licenceUploaded')}: ${licenceFileName}` : t('reg.licenceUpload')}
                      </span>
                      <input
                        id="partner-licence-file"
                        type="file"
                        accept="application/pdf,image/*"
                        className="sr-only"
                        disabled={uploadingLicence}
                        aria-invalid={errors.licenceDocument ? true : undefined}
                        aria-describedby={errors.licenceDocument ? 'partner-licenceDocument-error' : undefined}
                        onChange={(e) => void uploadLicence(e.target.files?.[0])}
                      />
                    </label>
                    <span className="mt-2 block text-sm font-normal leading-relaxed text-sw-muted">{t('reg.licenceDocumentHint')} {tx('reg.licenceUploadGuide', 'PDF or a clear photo, up to 10 MB. Make sure the licence number and expiry date are readable.')}</span>
                    {errors.licenceDocument ? <span id="partner-licenceDocument-error" role="alert" className="mt-2 block text-base font-semibold text-destructive">{errors.licenceDocument}</span> : null}
                  </div>
                )}
                  </div>
                </fieldset>
              )}
              <div className="rounded-sheet border border-sw-hairline bg-white/60 p-4 dark:bg-white/5">
                <label htmlFor="partner-declaration" className="flex min-h-12 cursor-pointer items-start gap-3 text-base leading-relaxed text-sw-ink">
                  <input
                    id="partner-declaration"
                    type="checkbox"
                    checked={declared}
                    onChange={(e) => { setDeclared(e.target.checked); setErrors((prev) => ({ ...prev, declared: '' })) }}
                    aria-invalid={errors.declared ? true : undefined}
                    aria-describedby={errors.declared ? 'partner-declared-error' : undefined}
                    className="mt-1 h-6 w-6 shrink-0 accent-sw-forest"
                  />
                  <span>{tx('reg.declaration', 'I confirm that the details above are true and the licence/registration is mine (or my organisation\'s). I understand my account opens only after verification and approval.')}</span>
                </label>
                {errors.declared ? <p id="partner-declared-error" role="alert" className="mt-2 text-base font-semibold text-destructive">{errors.declared}</p> : null}
              </div>
              {formError ? <p role="alert" className="rounded-3xl border border-destructive/30 bg-white/90 p-4 dark:bg-[#0d2f2a] text-base font-semibold leading-relaxed text-destructive">{formError}</p> : null}
              <AuthLegalLine />
              <button disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
                {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {loading ? t('reg.sending') : t('reg.submit')}
              </button>
              </>) : null}
            </form>
          )}

        </section>

        <AuthSidePanel variant="partner" />
      </main>
      <AuthFooter />
    </div>
  )
}
