'use client'
// Medicine catalogue bodies via i18n (English default, toggle changes
// all). Disclaimer uses med.substitutes.disclaimer — a human-review
// key: beta languages keep the Hindi text by design (lib/i18n.ts).
import Link from 'next/link'
import { AlertTriangle, Pill, ShieldCheck } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { formatINR } from '@/lib/money'
import type { PublicMedicine, SubstitutesResult } from '@/lib/generic-substitutes'

const BADGE = 'inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-4 py-2 text-sm font-semibold text-sw-forest'
const WARN = 'flex items-start gap-3 rounded-[1.25rem] bg-sw-mint p-5 text-base leading-relaxed text-sw-forest sm:p-6'

export function CatalogueIndexSection({ medicines }: { medicines: PublicMedicine[] }) {
  const t = useT()
  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <p className={BADGE}><Pill className="h-3.5 w-3.5" aria-hidden /> {t('pub.cat.badge')}</p>
      <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-[-0.02em] text-sw-forest sm:text-5xl">{t('pub.cat.all')}</h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">
        {t('pub.cat.sub')}{' '}
        <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">{t('pub.cat.searchPage')}</Link>.
      </p>
      <div className={`mt-6 ${WARN}`}>
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <p>{t('med.substitutes.disclaimer')}</p>
      </div>
      {medicines.length === 0 ? (
        <p className="mt-8 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-6 text-base">{t('pub.cat.empty')}</p>
      ) : (
        <ul className="mt-8 divide-y divide-sw-hairline rounded-[1.25rem] border border-sw-hairline bg-sw-card">
          {medicines.map((med) => (
            <li key={med.id} className="px-5 py-2 text-base">
              <Link prefetch={false} href={`/medicines/${med.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">
                {[med.name, med.strength, med.form].filter(Boolean).join(' ')}
              </Link>
              {med.composition ? <span className="block text-sw-muted">{med.composition}</span> : null}
              {med.prescriptionRequired || med.scheduleClass !== 'OTC' ? (
                <span className="mt-0.5 block text-xs text-sw-muted">{t('pub.cat.rxRequired')}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function CatalogueMedicineSection({ result }: { result: SubstitutesResult }) {
  const t = useT()
  const pub = result.source
  const title = [pub.name, pub.strength, pub.form].filter(Boolean).join(' ')
  const facts: Array<[string, string]> = [
    ...(pub.genericName ? [[t('pub.cat.generic'), pub.genericName] as [string, string]] : []),
    ...(pub.composition ? [[t('pub.cat.composition'), pub.composition] as [string, string]] : []),
    ...(pub.strength ? [[t('pub.cat.strength'), pub.strength] as [string, string]] : []),
    ...(pub.form ? [[t('pub.cat.form'), pub.form] as [string, string]] : []),
    ...(pub.manufacturer ? [[t('pub.cat.manufacturer'), pub.manufacturer] as [string, string]] : []),
    ...(pub.packSize ? [[t('pub.cat.pack'), pub.packSize] as [string, string]] : []),
    ...(pub.category ? [[t('pub.cat.category'), pub.category] as [string, string]] : []),
    ...(pub.mrpPaise !== null ? [[t('pub.cat.mrp'), formatINR(pub.mrpPaise)] as [string, string]] : []),
  ]
  const diffText = (option: SubstitutesResult['substitutes'][number]) =>
    option.priceComparison === 'COMPARABLE' && option.savingsPaise !== null && option.savingsPercent !== null
      ? option.savingsPaise > 0
        ? t('pub.cat.less', { amount: formatINR(option.savingsPaise), percent: option.savingsPercent })
        : option.savingsPaise < 0
          ? t('pub.cat.more', { amount: formatINR(-option.savingsPaise) })
          : t('pub.cat.sameMrp')
      : option.priceComparison === 'DIFFERENT_PACK_SIZE' ? t('pub.cat.diffPack') : '—'
  const schedule = pub.scheduleClass === 'X' ? t('pub.cat.schedX')
    : pub.scheduleClass === 'H1' ? t('pub.cat.schedH1')
    : pub.scheduleClass === 'H' || pub.prescriptionRequired ? t('pub.cat.schedH')
    : t('pub.cat.schedNone')
  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <nav aria-label={t('pub.cat.breadcrumb')} className="flex flex-wrap items-center gap-1 text-base text-sw-muted">
        <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full px-2 font-semibold text-sw-forest hover:underline">{t('pub.med.badge')}</Link>
        {' / '}
        <Link prefetch={false} href="/medicines/all" className="pressable inline-flex min-h-12 items-center rounded-full px-2 font-semibold text-sw-forest hover:underline">{t('pub.cat.all')}</Link>
        {' / '}
        <span aria-current="page">{pub.name}</span>
      </nav>
      <p className={`mt-6 ${BADGE}`}><Pill className="h-3.5 w-3.5" aria-hidden /> {t('pub.cat.info')}</p>
      <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-[-0.02em] text-sw-forest sm:text-5xl">{title}</h1>
      {pub.genericName ? <p className="mt-2 text-base text-sw-muted">{t('pubv2.generic')}: {pub.genericName}</p> : null}
      <div className={`mt-6 ${WARN}`}>
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <p>{t('med.substitutes.disclaimer')}</p>
      </div>
      <dl className="mt-8 divide-y divide-sw-hairline rounded-[1.25rem] border border-sw-hairline bg-sw-card">
        {facts.map(([label, value]) => (
          <div key={label} className="grid grid-cols-1 gap-0.5 px-4 py-3.5 text-base sm:grid-cols-[10rem_1fr] sm:gap-3 sm:px-5">
            <dt className="font-medium text-sw-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div className="grid grid-cols-1 gap-0.5 px-4 py-3.5 text-base sm:grid-cols-[10rem_1fr] sm:gap-3 sm:px-5">
          <dt className="font-medium text-sw-muted">{t('pub.cat.rxRule')}</dt>
          <dd>{schedule}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-sw-muted">{t('pub.cat.noUses')}</p>

      <h2 className="mt-12 text-3xl font-bold leading-[1.1] tracking-[-0.02em] text-sw-forest">{t('pub.cat.sameTitle')}</h2>
      {result.scheduleXBlocked ? (
        <p className="mt-4 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed">{t('pub.cat.schedXBlocked')}</p>
      ) : result.insufficientCatalogueData ? (
        <p className="mt-4 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed">{t('pub.cat.insufficient')}</p>
      ) : result.substitutes.length === 0 ? (
        <p className="mt-4 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed">{t('pub.cat.none')}</p>
      ) : (
        <>
          <p className="mt-3 text-base leading-relaxed text-sw-muted">
            {t('pub.cat.sameNote', { rx: pub.prescriptionRequired || pub.scheduleClass !== 'OTC' ? t('pub.cat.sameNoteRx') : '' })}
          </p>
          <ul className="mt-5 space-y-3 sm:hidden">
            {result.substitutes.map((option) => (
              <li key={option.medicine.id} className="rounded-[1.25rem] border border-sw-hairline bg-sw-card p-5 text-base">
                <Link prefetch={false} href={`/medicines/${option.medicine.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">
                  {option.medicine.name}
                </Link>
                {option.requiresPharmacistConfirmation ? (
                  <span className="mt-1 block text-xs text-sw-muted">{t('med.substitutes.rxPharmacist')}</span>
                ) : null}
                <dl className="mt-3 space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">{t('pub.cat.manufacturer')}</dt><dd className="min-w-0 break-words text-right font-medium">{option.medicine.manufacturer ?? '—'}</dd></div>
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">{t('pub.cat.pack')}</dt><dd className="min-w-0 break-words text-right font-medium">{option.medicine.packSize ?? '—'}</dd></div>
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">MRP</dt><dd className="font-semibold">{option.medicine.mrpPaise !== null ? formatINR(option.medicine.mrpPaise) : t('med.substitutes.priceUnknown')}</dd></div>
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">{t('pub.cat.colDiff')}</dt><dd className="min-w-0 break-words text-right font-medium">{diffText(option)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="mt-5 hidden overflow-x-auto rounded-[1.25rem] border border-sw-hairline bg-sw-card sm:block">
            <table className="w-full min-w-[36rem] text-left text-base">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-4 py-3">{t('pub.cat.colMedicine')}</th>
                  <th className="px-4 py-3">{t('pub.cat.manufacturer')}</th>
                  <th className="px-4 py-3">{t('pub.cat.pack')}</th>
                  <th className="px-4 py-3">MRP</th>
                  <th className="px-4 py-3">{t('pub.cat.colDiff')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sw-hairline">
                {result.substitutes.map((option) => (
                  <tr key={option.medicine.id}>
                    <td className="px-4 py-3">
                      <Link prefetch={false} href={`/medicines/${option.medicine.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">
                        {option.medicine.name}
                      </Link>
                      {option.requiresPharmacistConfirmation ? (
                        <span className="mt-1 block text-xs text-sw-muted">{t('med.substitutes.rxPharmacist')}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{option.medicine.manufacturer ?? '—'}</td>
                    <td className="px-4 py-3">{option.medicine.packSize ?? '—'}</td>
                    <td className="px-4 py-3">{option.medicine.mrpPaise !== null ? formatINR(option.medicine.mrpPaise) : t('med.substitutes.priceUnknown')}</td>
                    <td className="px-4 py-3">{diffText(option)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {result.relatedNotEquivalent.length > 0 ? (
        <>
          <h2 className="mt-12 text-2xl font-bold leading-[1.1] tracking-[-0.02em] text-sw-forest">{t('pub.cat.relatedTitle')}</h2>
          <p className="mt-3 text-base leading-relaxed text-sw-muted">{t('pub.cat.relatedNote')}</p>
          <ul className="mt-4 divide-y divide-sw-hairline rounded-[1.25rem] border border-sw-hairline bg-sw-card">
            {result.relatedNotEquivalent.map((related) => (
              <li key={related.medicine.id} className="px-5 py-2 text-base">
                <Link prefetch={false} href={`/medicines/${related.medicine.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">
                  {[related.medicine.name, related.medicine.strength, related.medicine.form].filter(Boolean).join(' ')}
                </Link>
                <span className="ml-2 text-xs font-medium text-sw-forest">{t('pub.cat.notEqual')}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <div className="mt-12 flex items-start gap-3 rounded-[1.25rem] bg-sw-mint p-6 text-base leading-relaxed text-sw-forest">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
        <div>
          <p>{t('med.substitutes.disclaimer')}</p>
          <p className="mt-3">
            {t('pub.cat.need')}{' '}
            <Link prefetch={false} href="/app/medicines" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">{t('pub.cat.searchApp')}</Link>{' '}
            {t('pub.cat.or')}{' '}
            <Link prefetch={false} href="/pharmacies" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline-offset-4 hover:underline">{t('pub.cat.verifiedPharmacies')}</Link>.{' '}
            {t('pub.cat.emergency')}
          </p>
        </div>
      </div>
    </section>
  )
}
