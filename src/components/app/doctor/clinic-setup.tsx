'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Store, Loader2, FlaskConical } from 'lucide-react'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState as DesignLoadingState } from '@/components/design/states'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { cardClass, clearPanelDraft, loadPanelDraft, PageHead, savePanelDraft, SectionHead, useInFlightGuard } from './shared'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { EmptyArt } from '@/components/design/empty-art'
import { SectionCard } from '@/components/design/section-card'
import { friendlyError } from '@/lib/friendly-error'

export function DocClinicSetup() {
  const t = useT()
  const [clinics, setClinics] = React.useState<any[]>([])
  const [labs, setLabs] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [savingLab, setSavingLab] = React.useState(false)

  // Form State - Pharmacy
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  // Optional licence evidence, stored on the PENDING pharmacy for the
  // admin verifier — it never self-approves.
  const [licenceNumber, setLicenceNumber] = React.useState('')
  const [licenceExpiryDate, setLicenceExpiryDate] = React.useState('')
  const [licenceDocumentUrl, setLicenceDocumentUrl] = React.useState('')
  const [justCreated, setJustCreated] = React.useState(false)

  // Form State - Lab
  const [labName, setLabName] = React.useState('')
  // Clinic settings (#99): what patients see when booking.
  const [specialty, setSpecialty] = React.useState('')
  const [qualification, setQualification] = React.useState('')
  const [feeRupees, setFeeRupees] = React.useState('')
  const [languages, setLanguages] = React.useState('')
  const [experienceYears, setExperienceYears] = React.useState('')
  const [savingSettings, setSavingSettings] = React.useState(false)
  const [settingsError, setSettingsError] = React.useState<string | null>(null)
  const [savedSettings, setSavedSettings] = React.useState('')
  const [partialError, setPartialError] = React.useState(false)
  const [reloadNonce, setReloadNonce] = React.useState(0)
  const [draftRestored, setDraftRestored] = React.useState(false)
  const guard = useInFlightGuard()
  const draftApplied = React.useRef(false)

  React.useEffect(() => {
    setPartialError(false)
    Promise.allSettled([
      api.get<{ clinics: any[]; doctor?: any }>('/doctor/clinic'),
      api.get<{ items: any[] }>('/doctor/labs'),
    ])
      .then(([clinicRes, labRes]) => {
        if (clinicRes.status === 'fulfilled') {
          setClinics((clinicRes.value.clinics || []).filter(Boolean))
          const d = clinicRes.value.doctor
          if (d) {
            setSpecialty(d.specialty || '')
            setQualification(d.qualification || '')
            setFeeRupees(d.consultationFee != null ? String(Math.round(Number(d.consultationFee) / 100)) : '')
            setLanguages(d.languages || '')
            setExperienceYears(d.experienceYears != null ? String(d.experienceYears) : '')
            setSavedSettings(JSON.stringify([
              d.specialty || '', d.qualification || '',
              d.consultationFee != null ? String(Math.round(Number(d.consultationFee) / 100)) : '',
              d.languages || '', d.experienceYears != null ? String(d.experienceYears) : '',
            ]))
          }
        }
        if (labRes.status === 'fulfilled') setLabs((labRes.value.items || []).filter(Boolean))
        // Partial failure chup nahi: ek hissa fail = "koi nahi hai" jhooth hoga.
        if (clinicRes.status === 'rejected' || labRes.status === 'rejected') {
          setPartialError(true)
          if (clinicRes.status === 'rejected' && labRes.status === 'rejected') {
            toast.error(t('pro3.doc.clinic.loadError'))
          }
        }
      })
      .finally(() => setLoading(false))
  }, [reloadNonce])

  // Draft restore (pharmacy standard): unsaved clinic/pharmacy/lab
  // entries survive a reload; cleared on each successful save.
  React.useEffect(() => {
    if (loading || draftApplied.current) return
    draftApplied.current = true
    const d = loadPanelDraft<any>('swasth-doc-draft:', 'clinic-setup', 7 * 24 * 60 * 60 * 1000)
    if (!d) return
    let restored = false
    if (d.settings) {
      setSpecialty(d.settings.specialty || ''); setQualification(d.settings.qualification || '')
      setFeeRupees(d.settings.feeRupees || ''); setLanguages(d.settings.languages || '')
      setExperienceYears(d.settings.experienceYears || ''); restored = true
    }
    if (d.pharmacy && (d.pharmacy.name || d.pharmacy.email)) {
      setName(d.pharmacy.name || ''); setEmail(d.pharmacy.email || '')
      setLicenceNumber(d.pharmacy.licenceNumber || ''); setLicenceExpiryDate(d.pharmacy.licenceExpiryDate || '')
      setLicenceDocumentUrl(d.pharmacy.licenceDocumentUrl || ''); restored = true
    }
    if (d.labName) { setLabName(d.labName); restored = true }
    if (restored) setDraftRestored(true)
  }, [loading])
  React.useEffect(() => {
    if (!draftApplied.current) return
    const settings = { specialty, qualification, feeRupees, languages, experienceYears }
    const pharmacy = { name, email, licenceNumber, licenceExpiryDate, licenceDocumentUrl }
    const settingsSaved = savedSettings !== '' &&
      savedSettings === JSON.stringify([specialty, qualification, feeRupees, languages, experienceYears])
    if (settingsSaved && !name && !email && !labName) { clearPanelDraft('swasth-doc-draft:', 'clinic-setup'); return }
    savePanelDraft('swasth-doc-draft:', 'clinic-setup', {
      settings: settingsSaved ? undefined : settings,
      pharmacy: name || email ? pharmacy : undefined,
      labName: labName || undefined,
    })
  }, [specialty, qualification, feeRupees, languages, experienceYears, savedSettings, name, email, licenceNumber, licenceExpiryDate, licenceDocumentUrl, labName])
  const clearDraft = () => {
    clearPanelDraft('swasth-doc-draft:', 'clinic-setup')
    setDraftRestored(false)
    setName(''); setEmail(''); setLicenceNumber(''); setLicenceExpiryDate(''); setLicenceDocumentUrl(''); setLabName('')
  }

  const settingsDirty =
    savedSettings === ''
      ? Boolean(specialty || qualification || feeRupees || languages || experienceYears)
      : savedSettings !== JSON.stringify([specialty, qualification, feeRupees, languages, experienceYears])

  const saveSettings = async () => {
    if (!guard.acquire('settings')) return
    try { await saveSettingsInner() } finally { guard.release('settings') }
  }
  const saveSettingsInner = async () => {
    // Khaali/galat fee chup-chaap ₹0 ban jati thi — ab saaf error + focus.
    const fee = feeRupees.trim() === '' ? NaN : Number(feeRupees)
    if (!Number.isFinite(fee) || fee < 0 || fee > 100_000) {
      setSettingsError(t('pro3.lab.validPrice'))
      document.getElementById('set-fee')?.focus()
      return
    }
    const exp = experienceYears.trim() === '' ? 0 : Number(experienceYears)
    if (!Number.isInteger(exp) || exp < 0 || exp > 80) {
      setSettingsError(t('common.error'))
      document.getElementById('set-exp')?.focus()
      return
    }
    setSettingsError(null)
    setSavingSettings(true)
    try {
      await api.patch('/doctor/clinic', {
        specialty: specialty.trim(),
        qualification: qualification.trim(),
        consultationFeePaise: Math.round(fee * 100),
        languages: languages.trim(),
        experienceYears: exp,
      })
      setSavedSettings(JSON.stringify([specialty, qualification, feeRupees, languages, experienceYears]))
      toast.success(t('fix3.settingsSaved'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setSavingSettings(false)
    }
  }

  const handleCreatePharmacy = async () => {
    if (!guard.acquire('pharmacy')) return
    try { await createPharmacyInner() } finally { guard.release('pharmacy') }
  }
  const createPharmacyInner = async () => {
    if (!name.trim() || !email.trim()) {
      toast.error(t('pro3.doc.clinic.allFieldsRequired'))
      document.getElementById(!name.trim() ? 'clinicName' : 'pharmaEmail')?.focus()
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error(t('pro3.doc.clinic.allFieldsRequired'))
      document.getElementById('pharmaEmail')?.focus()
      return
    }
    if (licenceExpiryDate && licenceExpiryDate < new Date().toISOString().slice(0, 10)) {
      toast.error(t('common.error'))
      document.getElementById('clinicLicenceExpiry')?.focus()
      return
    }
    if (licenceDocumentUrl.trim()) {
      try { new URL(licenceDocumentUrl.trim()) } catch {
        toast.error(t('common.error'))
        document.getElementById('clinicLicenceDocument')?.focus()
        return
      }
    }
    try {
      setSaving(true)
      const res = await api.post<{ clinics: any[]; verificationStatus?: string }>('/doctor/clinic', {
        name: name.trim(), email: email.trim(),
        ...(licenceNumber.trim() ? { licenceNumber: licenceNumber.trim() } : {}),
        ...(licenceExpiryDate ? { licenceExpiryDate } : {}),
        ...(licenceDocumentUrl.trim() ? { licenceDocumentUrl: licenceDocumentUrl.trim() } : {}),
      })
      // Server creates it PENDING — never claim it is live/approved.
      toast.success(t('pro3.doc.clinic.pendingVerification'))
      setJustCreated(true)
      setClinics((res.clinics || []).filter(Boolean))
      setName('')
      setEmail('')
      setLicenceNumber('')
      setLicenceExpiryDate('')
      setLicenceDocumentUrl('')
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  const handleCreateLab = async () => {
    if (!guard.acquire('lab')) return
    try { await createLabInner() } finally { guard.release('lab') }
  }
  const createLabInner = async () => {
    if (!labName.trim()) {
      toast.error(t('pro3.doc.clinic.labNameRequired'))
      document.getElementById('labName')?.focus()
      return
    }
    try {
      setSavingLab(true)
      const res = await api.post<{ lab: any }>('/doctor/labs', { name: labName.trim() })
      toast.success(t('pro3.doc.clinic.labCreated'))
      if (res.lab) setLabs((prev) => [...prev, res.lab])
      setLabName('')
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setSavingLab(false)
    }
  }

  if (loading) return <DesignLoadingState label={t('pro3.doc.clinic.loading')} rows={3} />

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-28 text-sw-ink min-[600px]:pb-4">
      <section className="space-y-5">
        <PageHead
          eyebrow={t('pro3.doc.clinic.eyebrow')}
          title={t('pro3.doc.clinic.title')}
          accent={t('pro3.doc.clinic.accent')}
          sub={t('pro3.doc.clinic.sub')}
        />

        {partialError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
            <p className="text-base font-semibold text-destructive">{t('pro3.doc.clinic.loadError')}</p>
            <button type="button" onClick={() => { setLoading(true); setReloadNonce((n) => n + 1) }} className="min-h-12 rounded-full border border-input bg-sw-card px-5 text-base font-bold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              {t('common.retry')}
            </button>
          </div>
        ) : null}

        {draftRestored ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-sw-mint px-4 py-3">
            <p className="text-base font-semibold text-sw-forest">{t('pharmv8.draftRestored')}</p>
            <button type="button" onClick={clearDraft} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">{t('pharmv8.clearDraft')}</button>
          </div>
        ) : null}

        <details className="rounded-card border border-sw-hairline bg-sw-card px-4 py-3">
          <summary className="min-h-12 cursor-pointer text-base font-bold text-sw-forest">{t('fix3.licenceDetails')}</summary>
          <div className="pt-3"><LicencePanel entityType="doctor" /></div>
        </details>

        <div className={cardClass}>
          <SectionHead title={t('fix3.clinicSettings')} caption={t('fix3.clinicSettingsHint')} />
          <form onSubmit={(e) => { e.preventDefault(); void saveSettings() }} noValidate>
          <div className="grid gap-5 min-[600px]:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="set-specialty">{t('fix3.specialty')}</Label>
              <Input id="set-specialty" value={specialty} onChange={(e) => setSpecialty(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="set-qualification">{t('fix3.qualification')}</Label>
              <Input id="set-qualification" value={qualification} onChange={(e) => setQualification(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="set-fee">{t('fix3.consultFee')}</Label>
              <Input id="set-fee" type="number" min={0} inputMode="numeric" value={feeRupees} onChange={(e) => { setFeeRupees(e.target.value); setSettingsError(null) }} aria-invalid={settingsError ? true : undefined} aria-describedby={settingsError ? 'settings-error' : undefined} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="set-exp">{t('fix3.experienceYears')}</Label>
              <Input id="set-exp" type="number" min={0} max={80} inputMode="numeric" value={experienceYears} onChange={(e) => setExperienceYears(e.target.value)} />
            </div>
            <div className="space-y-2 min-[600px]:col-span-2">
              <Label htmlFor="set-languages">{t('fix3.languages')}</Label>
              <Input id="set-languages" value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="Hindi, English" />
            </div>
          </div>
          <p className="mt-4 rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-ink">{t('fix3.slotsNote')}</p>
          {settingsError ? <p id="settings-error" role="alert" className="mt-4 text-base font-bold text-destructive">{settingsError}</p> : null}
          <div className="mt-5 border-t border-sw-hairline pt-5">
            <ArrowButton type="submit" className="w-full justify-between font-bold sm:w-auto" disabled={savingSettings || !settingsDirty} aria-busy={savingSettings || undefined}>
              {savingSettings ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
              {t('common.save')}
              {settingsDirty ? <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-lime ring-2 ring-sw-forest/20" /> : null}
            </ArrowButton>
          </div>
          </form>
        </div>

        {clinics.length > 0 ? (
          <SectionCard title={t('pro3.doc.clinic.existingPharmacies')} eyebrow={t('v6.doc.clinic.pharmaciesSub', { n: clinics.length })}>
            <div className="space-y-2">
              {clinics.map(clinic => (
                <div key={clinic.id} className="space-y-3">
                  <RichRow
                    icon={<Store className="size-5" aria-hidden />}
                    title={clinic.name || '—'}
                    sub={clinic.user?.email || t('pro3.doc.clinic.notAvailable')}
                    meta={t('pro3.doc.clinic.emailLabel')}
                    status={clinic.verificationStatus === 'PENDING' ? t('pro3.doc.clinic.pendingVerification') : clinic.verificationStatus === 'APPROVED' ? t('pro3.doc.dash.verified') : clinic.verificationStatus ? String(clinic.verificationStatus).replaceAll('_', ' ') : t('v6.doc.clinic.live')}
                    statusTone={clinic.verificationStatus === 'PENDING' ? 'warn' : 'ok'}
                  />
                  <Timeline
                    steps={[
                      { label: t('v6.doc.clinic.stepCreated'), state: 'done' },
                      { label: t('v6.doc.clinic.stepVerification'), sub: clinic.verificationStatus === 'PENDING' ? t('pro3.doc.clinic.pendingVerification') : undefined, state: clinic.verificationStatus === 'PENDING' ? 'current' : 'done' },
                      { label: t('v6.doc.clinic.stepLive'), state: clinic.verificationStatus === 'PENDING' ? 'todo' : 'current' },
                    ]}
                  />
                </div>
              ))}
            </div>
          </SectionCard>
        ) : (
          <EmptyArt kind="shield" title={t('v6.doc.clinic.noPharmacyTitle')} sub={t('v6.doc.clinic.noPharmacySub')} />
        )}

        <div className={cardClass}>
          <SectionHead
            title={clinics.length > 0
              ? t('pro3.doc.clinic.addAnotherPharmacy')
              : t('pro3.doc.clinic.createPharmacy')}
            caption={t('pro3.doc.clinic.createPharmacyCaption')}
          />
          <form onSubmit={(e) => { e.preventDefault(); void handleCreatePharmacy() }} noValidate>
          <div className="grid gap-5 min-[600px]:grid-cols-2">
            <div className="space-y-2 min-[600px]:col-span-2">
              <Label htmlFor="clinicName">
                <Store className="size-5 text-sw-olive" aria-hidden />
                {t('pro3.doc.clinic.pharmacyName')}
              </Label>
              <Input
                id="clinicName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('pro3.doc.clinic.pharmacyNamePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pharmaEmail">{t('pro3.doc.clinic.pharmacistEmail')}</Label>
              <Input
                id="pharmaEmail"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('pro3.doc.clinic.pharmacistEmailPlaceholder')}
              />
            </div>
            <p className="rounded-card bg-sw-mint px-4 py-3 text-base leading-relaxed text-sw-forest">
              {t('fix3.inviteHint')}
            </p>
            <div className="space-y-2">
              <Label htmlFor="clinicLicenceNumber">{t('pro3.doc.clinic.licenceNumber')}</Label>
              <Input id="clinicLicenceNumber" autoComplete="off" value={licenceNumber} onChange={(e) => setLicenceNumber(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clinicLicenceExpiry">{t('pro3.doc.clinic.licenceExpiry')}</Label>
              <Input id="clinicLicenceExpiry" type="date" min={new Date().toISOString().slice(0, 10)} value={licenceExpiryDate} onChange={(e) => setLicenceExpiryDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clinicLicenceDocument">{t('pro3.doc.clinic.licenceDocument')}</Label>
              <Input id="clinicLicenceDocument" type="url" value={licenceDocumentUrl} onChange={(e) => setLicenceDocumentUrl(e.target.value)} />
            </div>
          </div>
          {justCreated && (
            <p role="status" className="mt-5 rounded-card bg-sw-lime px-4 py-3 text-base font-semibold text-sw-forest">
              {t('pro3.doc.clinic.pendingVerification')}
            </p>
          )}
          <div className="mt-6 border-t border-sw-hairline pt-5">
            <ArrowButton type="submit" className="w-full justify-between font-bold sm:w-auto" disabled={saving} aria-busy={saving || undefined}>
              {saving ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
              {t('pro3.doc.clinic.createPharmacyButton')}
            </ArrowButton>
          </div>
          </form>
        </div>
      </section>

      <section className="space-y-5 border-t border-sw-hairline pt-8">
        <div>
          <Eyebrow className="text-sm font-bold">{t('prov2.doc.clinicLabsEyebrow')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-[1.75rem] font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
            <FlaskConical className="size-7 shrink-0 text-sw-olive" aria-hidden />
            {t('pro3.doc.clinic.myLabs')}
          </h2>
        </div>

        {labs.length > 0 ? (
          <div className="space-y-2">
            {labs.map(lab => (
              <RichRow
                key={lab.id}
                icon={<FlaskConical className="size-5" aria-hidden />}
                title={lab.name || '—'}
                sub={t('v6.doc.clinic.labSub')}
                status={t('v6.doc.clinic.live')}
                statusTone="ok"
              />
            ))}
          </div>
        ) : (
          <EmptyArt kind="doc" title={t('v6.doc.clinic.noLabTitle')} sub={t('v6.doc.clinic.noLabSub')} />
        )}

        <div className={cardClass}>
          <SectionHead
            title={t('pro3.doc.clinic.createLab')}
            caption={t('pro3.doc.clinic.createLabCaption')}
          />
          <form onSubmit={(e) => { e.preventDefault(); void handleCreateLab() }} noValidate>
          <div className="space-y-2">
            <Label htmlFor="labName">{t('pro3.doc.clinic.labName')}</Label>
            <Input
              id="labName"
              value={labName}
              onChange={(e) => setLabName(e.target.value)}
              placeholder={t('pro3.doc.clinic.labNamePlaceholder')}
            />
          </div>
          <div className="mt-6 border-t border-sw-hairline pt-5">
            <Button
              variant="outline"
              size="sm"
              className="min-h-14 w-full px-6 sm:w-auto"
              type="submit"
              disabled={savingLab}
              aria-busy={savingLab || undefined}
            >
              {savingLab ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
              {t('pro3.doc.clinic.createLabButton')}
            </Button>
          </div>
          </form>
        </div>
      </section>
    </div>
  )
}
