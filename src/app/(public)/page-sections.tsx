'use client'
// Public sub-page bodies via i18n (medicines/pharmacies/doctors/help/
// accessibility): language toggle changes EVERYTHING, English default.
// Server page.tsx files keep metadata + English JSON-LD (mirrors the
// default-language visible copy, same pattern as the homepage).
import Link from 'next/link'
import {
  Accessibility, BellRing, Boxes, CalendarCheck, ClipboardList, FileText,
  FileUp, FlaskConical, LifeBuoy, Mic, Phone, Pill, Search, ShieldCheck,
  Stethoscope, Store, Wallet, type LucideIcon,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { CtaRow, FaqList } from './_components'

type T = ReturnType<typeof useT>
const faqs = (t: T, prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ q: t(`${prefix}.faq${i + 1}.q`), a: t(`${prefix}.faq${i + 1}.a`) }))

function Badge({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </p>
  )
}
function Features({ t, prefix, icons }: { t: T; prefix: string; icons: LucideIcon[] }) {
  return (
    <div className="mt-12 grid gap-4 sm:grid-cols-2">
      {icons.map((Icon, i) => (
        <article key={i} className="rounded-2xl border border-border/60 bg-card p-6 shadow-parcha">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <h2 className="mt-4 text-lg font-semibold">{t(`${prefix}.f${i + 1}t`)}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(`${prefix}.f${i + 1}d`)}</p>
        </article>
      ))}
    </div>
  )
}
function FaqBlock({ t, prefix, n }: { t: T; prefix: string; n: number }) {
  return (
    <>
      <h2 className="mt-14 text-2xl font-bold tracking-tight">{t('pub.common.faq')}</h2>
      <div className="mt-6 max-w-3xl"><FaqList items={faqs(t, prefix, n)} /></div>
    </>
  )
}
function CrossLink({ text, href, label }: { text: string; href: string; label: string }) {
  return (
    <p className="mt-8 text-sm text-muted-foreground">
      {text}{' '}
      <Link href={href} className="font-medium text-primary underline-offset-4 hover:underline">{label}</Link>
    </p>
  )
}
const H1 = 'mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl'
const SUB = 'mt-4 max-w-2xl leading-relaxed text-muted-foreground md:text-lg'
const SECTION = 'mx-auto max-w-6xl px-4 py-12 md:py-14'

export function MedicinesSection() {
  const t = useT()
  return (
    <section className={SECTION}>
      <Badge icon={Pill} label={t('pub.med.badge')} />
      <h1 className={H1}>{t('pub.med.title')}</h1>
      <p className={SUB}>{t('pub.med.sub')}</p>
      <div className="mt-7"><CtaRow primary={{ href: '/app/medicines', label: t('pub.med.cta1') }} secondary={{ href: '/app/requests/new', label: t('pub.med.cta2') }} /></div>
      <Features t={t} prefix="pub.med" icons={[Search, BellRing, FileUp, Mic]} />
      <div className="mt-8 flex items-start gap-3 rounded-2xl border border-border/60 bg-muted/30 p-6">
        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
        <div className="text-sm leading-relaxed">
          <h2 className="text-base font-semibold">{t('pub.med.rx.t')}</h2>
          <p className="mt-1.5 text-muted-foreground">{t('pub.med.rx.d')}</p>
        </div>
      </div>
      <FaqBlock t={t} prefix="pub.med" n={5} />
      <CrossLink text={t('pub.med.cross')} href="/pharmacies" label={t('pub.med.cross.l')} />
    </section>
  )
}

export function PharmaciesSection() {
  const t = useT()
  return (
    <section className={SECTION}>
      <Badge icon={Store} label={t('pub.pharm.badge')} />
      <h1 className={H1}>{t('pub.pharm.title')}</h1>
      <p className={SUB}>{t('pub.pharm.sub')}</p>
      <div className="mt-7"><CtaRow primary={{ href: '/register?role=PHARMACY', label: t('pub.pharm.cta1') }} secondary={{ href: '/app/pharmacies', label: t('pub.pharm.cta2') }} /></div>
      <h2 className="mt-14 text-2xl font-bold tracking-tight">{t('pub.pharm.ben.title')}</h2>
      <div className="-mt-6"><Features t={t} prefix="pub.pharm" icons={[BellRing, Boxes, ClipboardList, Wallet]} /></div>
      <div className="mt-8 flex items-start gap-3 rounded-2xl border border-border/60 bg-muted/30 p-6">
        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
        <div className="text-sm leading-relaxed">
          <h2 className="text-base font-semibold">{t('pub.pharm.ver.t')}</h2>
          <p className="mt-1.5 text-muted-foreground">{t('pub.pharm.ver.d')}</p>
        </div>
      </div>
      <FaqBlock t={t} prefix="pub.pharm" n={5} />
      <CrossLink text={t('pub.pharm.cross')} href="/medicines" label={t('pub.pharm.cross.l')} />
    </section>
  )
}

export function DoctorsSection() {
  const t = useT()
  return (
    <section className={SECTION}>
      <Badge icon={Stethoscope} label={t('pub.doc.badge')} />
      <h1 className={H1}>{t('pub.doc.title')}</h1>
      <p className={SUB}>{t('pub.doc.sub')}</p>
      <div className="mt-7"><CtaRow primary={{ href: '/app/doctors', label: t('pub.doc.cta1') }} secondary={{ href: '/app/labs', label: t('pub.doc.cta2') }} /></div>
      <Features t={t} prefix="pub.doc" icons={[CalendarCheck, FileText, FlaskConical, Stethoscope]} />
      <div className="mt-8 rounded-2xl border border-destructive/40 bg-destructive/10 p-6 text-sm leading-relaxed text-destructive">
        <h2 className="text-base font-semibold">{t('pub.doc.em.t')}</h2>
        <p className="mt-1.5">
          {t('pub.doc.em.d', { number: '112' }).split('112')[0]}
          <a href="tel:112" className="font-semibold underline">112</a>
          {t('pub.doc.em.d', { number: '112' }).split('112').slice(1).join('112')}
        </p>
      </div>
      <FaqBlock t={t} prefix="pub.doc" n={5} />
      <CrossLink text={t('pub.doc.cross')} href="/medicines" label={t('pub.doc.cross.l')} />
    </section>
  )
}

export function HelpSection() {
  const t = useT()
  const cards = [
    { href: '/medicines', n: 1 }, { href: '/pharmacies', n: 2 }, { href: '/doctors', n: 3 },
  ]
  return (
    <section className={SECTION}>
      <Badge icon={LifeBuoy} label={t('pub.help.badge')} />
      <h1 className={H1}>{t('pub.help.title')}</h1>
      <p className={SUB}>{t('pub.help.sub')}</p>
      <div className="mt-7"><CtaRow primary={{ href: '/app/support', label: t('pub.help.cta1') }} secondary={{ href: '/login', label: t('pub.help.cta2') }} /></div>
      <div className="mt-10 flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-6 text-sm leading-relaxed text-destructive">
        <Phone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <p>
          <strong>{t('pub.help.em.t')}</strong>{' '}
          {t('pub.help.em.d', { number: '112' }).split('112')[0]}
          <a href="tel:112" className="font-semibold underline">112</a>
          {t('pub.help.em.d', { number: '112' }).split('112').slice(1).join('112')}
        </p>
      </div>
      <h2 className="mt-14 text-2xl font-bold tracking-tight">{t('pub.help.faq.title')}</h2>
      <div className="mt-6 max-w-3xl"><FaqList items={faqs(t, 'pub.help', 9)} /></div>
      <div className="mt-10 grid gap-4 text-sm sm:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-2xl border border-border/60 bg-card p-5 shadow-parcha transition-colors hover:border-primary/40">
            <span className="font-semibold">{t(`pub.help.card${c.n}.t`)}</span>
            <span className="mt-1 block text-muted-foreground">{t(`pub.help.card${c.n}.d`)}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function AccessibilitySection() {
  const t = useT()
  const list = (prefix: string, n: number) => (
    <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
      {Array.from({ length: n }, (_, i) => <li key={i}>{t(`${prefix}${i + 1}`)}</li>)}
    </ul>
  )
  return (
    <section className="mx-auto max-w-3xl px-4 py-12 md:py-14">
      <Badge icon={Accessibility} label={t('pub.a11y.badge')} />
      <h1 className={H1}>{t('pub.a11y.title')}</h1>
      <p className="mt-4 leading-relaxed text-muted-foreground">
        {t('pub.a11y.intro', { standard: 'WCAG 2.2 Level AA' }).split('WCAG 2.2 Level AA')[0]}
        <strong className="text-foreground">WCAG 2.2 Level AA</strong>
        {t('pub.a11y.intro', { standard: 'WCAG 2.2 Level AA' }).split('WCAG 2.2 Level AA')[1]}
      </p>
      <p className="mt-3 leading-relaxed text-muted-foreground">
        <strong className="text-foreground">{t('pub.a11y.honest.t')}</strong> {t('pub.a11y.honest.d')}
      </p>
      <h2 className="mt-10 text-xl font-semibold">{t('pub.a11y.done.t')}</h2>
      {list('pub.a11y.done', 6)}
      <h2 className="mt-10 text-xl font-semibold">{t('pub.a11y.limits.t')}</h2>
      {list('pub.a11y.limit', 4)}
      <h2 className="mt-10 text-xl font-semibold">{t('pub.a11y.report.t')}</h2>
      <p className="mt-3 leading-relaxed text-muted-foreground">{t('pub.a11y.report.d')}</p>
      <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
        <li>
          {t('pub.a11y.report.email')}{' '}
          <Link href="/legal/accessibility" className="font-medium text-primary underline-offset-4 hover:underline">/legal/accessibility</Link>{' '}
          {t('pub.a11y.report.subject')}
        </li>
        <li>
          {t('pub.a11y.report.support')}{' '}
          <Link href="/help" className="font-medium text-primary underline-offset-4 hover:underline">{t('pub.a11y.report.help')}</Link>.
        </li>
        <li>{t('pub.a11y.report.emergency')}</li>
      </ul>
      <p className="mt-10 text-sm text-muted-foreground">
        {t('pub.a11y.updated')}{' '}
        <Link href="/legal/accessibility" className="font-medium text-primary underline-offset-4 hover:underline">/legal/accessibility</Link>.
      </p>
    </section>
  )
}
