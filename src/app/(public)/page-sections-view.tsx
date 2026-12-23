// Public sub-page bodies via i18n (medicines/pharmacies/doctors/help/
// accessibility): chosen language (Profile/Settings) changes EVERYTHING, English default.
// Server page.tsx files keep metadata + English JSON-LD (mirrors the
// default-language visible copy, same pattern as the homepage).
// v6: shared editorial hero (copy + forest vignette panel with the
// page's own feature chips), varied feature cards (first wide/forest),
// trust ledgers, RichRow cross-links — no more identical
// badge+h1+2x2-grid template on every page. No invented claims.
import Link from 'next/link'
import {
  Accessibility, AlertTriangle, ArrowUpRight, BellRing, Boxes, CalendarCheck,
  Check, ClipboardList, FileText, FileUp, FlaskConical, LifeBuoy, Mic,
  Pill, Search, ShieldCheck, Stethoscope, Store, Wallet, type LucideIcon,
} from 'lucide-react'
import type { TFunc } from './server-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { CtaRow, FaqList } from './_components'
import { PublicDirectoryLazy } from './directory-lazy'

type T = TFunc
const faqs = (t: T, prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ q: t(`${prefix}.faq${i + 1}.q`), a: t(`${prefix}.faq${i + 1}.a`) }))

const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage:
    'radial-gradient(rgba(232,196,118,0.16) 1px, transparent 1px), linear-gradient(160deg, var(--sw-forest) 0%, var(--sw-forest-deep) 100%)',
  backgroundSize: '22px 22px, 100% 100%',
}

/** Editorial page hero: copy left, forest vignette right (feature
 *  chips floating over ghost wordmark). Compact strip on phone. */
function PageHero({
  t, icon: Icon, badge, title, sub, chips, children,
}: {
  t: T; icon: LucideIcon; badge: string; title: string; sub: string
  chips: string[]; children?: React.ReactNode
}) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
      <div className="min-w-0 lg:col-span-7">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-4 py-2 text-sm font-bold text-sw-forest">
          <span aria-hidden>✦</span><Icon className="h-4 w-4" aria-hidden /> {badge}
        </p>
        <h1 className="sw-home-title mt-5 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-sw-muted">{sub}</p>
        {children}
      </div>
      <div className="relative overflow-hidden rounded-sheet p-5 shadow-[0_32px_64px_-40px_rgba(7,42,38,0.8)] sm:p-6 lg:col-span-5" style={panelStyle}>
        <span className="pointer-events-none absolute -end-12 -top-12 h-44 w-44 rounded-full border border-sw-lime/25" />
        <span className="sw-ghost pointer-events-none absolute top-3 start-5 select-none text-[3rem] font-extrabold leading-none tracking-[-0.03em] text-white/10 sm:text-[3.6rem]" data-ghost="Swasth." />
        <div className="relative mt-12 flex flex-col items-start gap-2.5 sm:mt-14">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
            <Icon className="h-7 w-7" aria-hidden />
          </span>
          {chips.map((c, i) => (
            <span
              key={c}
              className={`inline-flex max-w-full items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold leading-snug shadow-[0_16px_32px_-20px_rgba(7,42,38,0.8)] ${
                i % 2 === 0 ? 'bg-white text-sw-forest' : 'ms-6 bg-sw-mint text-sw-forest sm:ms-10'
              }`}
              style={{ animationDelay: `${i * 0.9}s` }}
            >
              <Check className="h-4 w-4 shrink-0 text-sw-olive" aria-hidden /> <span className="min-w-0">{c}</span>
            </span>
          ))}
          <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-sw-lime">
            <ShieldCheck className="h-4 w-4" aria-hidden /> {t('pub.hero.badge')}
          </span>
        </div>
      </div>
    </div>
  )
}

const FEATURE_TONES = [
  { tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest', ghost: 'text-white/10' },
  { tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', ghost: 'text-sw-forest/[0.07]' },
  { tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-white text-sw-forest', ghost: 'text-sw-forest/[0.07]' },
  { tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', ghost: 'text-sw-forest/[0.07]' },
]

function Features({ t, prefix, icons, heading }: { t: T; prefix: string; icons: LucideIcon[]; heading?: string }) {
  return (
    <>
      <div className="mt-14 flex flex-wrap items-end justify-between gap-3 sm:mt-20">
        <h2 className="text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{heading ?? t('pub6.feat.title')}</h2>
        <Eyebrow>{t('pub2.svc.eyebrow')}</Eyebrow>
      </div>
      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        {icons.map((Icon, i) => {
          const c = FEATURE_TONES[i % FEATURE_TONES.length]
          return (
            <article
              key={i}
              className={`relative overflow-hidden rounded-sheet p-6 transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] sm:p-7 ${c.tone} ${i === 0 ? 'sm:col-span-2' : ''}`}
            >
              <span aria-hidden data-ghost={String(i + 1).padStart(2, '0')} className={`sw-ghost pointer-events-none absolute -top-3 end-4 select-none text-7xl font-extrabold tabular-nums tracking-[-0.03em] ${c.ghost}`} />
              <span className={`relative flex h-14 w-14 items-center justify-center rounded-full ${c.chip}`}>
                <Icon className="h-7 w-7" aria-hidden />
              </span>
              <h3 className="relative mt-5 text-xl font-bold tracking-[-0.01em]">{t(`${prefix}.f${i + 1}t`)}</h3>
              <p className={`relative mt-2 max-w-2xl text-base leading-relaxed ${c.sub}`}>{t(`${prefix}.f${i + 1}d`)}</p>
            </article>
          )
        })}
      </div>
    </>
  )
}

function TrustLedger({ title, text }: { title: string; text: string }) {
  return (
    <div className="relative mt-6 overflow-hidden rounded-sheet p-4 sm:p-6" style={panelStyle}>
      <span aria-hidden className="sw-ghost pointer-events-none absolute bottom-2 end-4 select-none text-[6rem] font-extrabold leading-none tracking-[-0.03em] text-white/10" data-ghost="Swasth." />
      <div className="relative flex items-start gap-4 rounded-card border border-white/50 bg-white/90 p-5 backdrop-blur-md dark:bg-[#122a1e]/95 sm:p-6">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
          <ShieldCheck className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 text-base leading-relaxed">
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-sw-forest">{title}</h2>
          <p className="mt-1.5 text-sw-muted">{text}</p>
        </div>
      </div>
    </div>
  )
}

function FaqBlock({ t, prefix, n }: { t: T; prefix: string; n: number }) {
  return (
    <>
      <h2 className="mt-14 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:mt-20 sm:text-4xl">{t('pub.common.faq')}</h2>
      <div className="mt-7 max-w-3xl"><FaqList items={faqs(t, prefix, n)} /></div>
    </>
  )
}

function CrossLink({ text, href, label }: { text: string; href: string; label: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="group mt-8 block overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card outline-none transition duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
    >
      <RichRow avatarText={label} title={label} sub={text} chevron />
    </Link>
  )
}

const SECTION = 'mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8'

export function MedicinesSectionView({ t }: { t: TFunc }) {
  return (
    <section className={SECTION}>
      <PageHero
        t={t} icon={Pill} badge={t('pub.med.badge')} title={t('pub.med.title')} sub={t('pub.med.sub')}
        chips={[t('pub.med.f1t'), t('pub.med.f2t'), t('pub.med.f3t')]}
      >
        <div className="mt-7"><CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/app/medicines', label: t('pub.med.cta1') }} secondary={{ href: '/app/requests/new', label: t('pub.med.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="medicines" heading={t('pub.dir.medicines')} />
      <Features t={t} prefix="pub.med" icons={[Search, BellRing, FileUp, Mic]} />
      <TrustLedger title={t('pub.med.rx.t')} text={t('pub.med.rx.d')} />
      <FaqBlock t={t} prefix="pub.med" n={5} />
      <CrossLink text={t('pub.med.cross')} href="/pharmacies" label={t('pub.med.cross.l')} />
    </section>
  )
}

export function PharmaciesSectionView({ t }: { t: TFunc }) {
  const steps = t('reg.steps').split('·').map((s) => s.trim().replace(/^\d+\.\s*/, '')).filter(Boolean)
  return (
    <section className={SECTION}>
      <PageHero
        t={t} icon={Store} badge={t('pub.pharm.badge')} title={t('pub.pharm.title')} sub={t('pub.pharm.sub')}
        chips={[t('pub.pharm.f1t'), t('pub.pharm.f2t'), t('pub.pharm.f3t')]}
      >
        <div className="mt-7"><CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/partner-apply?role=PHARMACY', label: t('pub.pharm.cta1') }} secondary={{ href: '/app/pharmacies', label: t('pub.pharm.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="pharmacies" heading={t('pub.dir.pharmacies')} />
      <Features t={t} prefix="pub.pharm" icons={[BellRing, Boxes, ClipboardList, Wallet]} heading={t('pub.pharm.ben.title')} />
      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <Eyebrow>{t('auth6.reg.next')}</Eyebrow>
          <div className="mt-5">
            <Timeline steps={steps.map((label, i) => ({ label, state: i === 0 ? 'current' : 'todo' }))} />
          </div>
        </div>
        <div className="relative overflow-hidden rounded-sheet bg-sw-mint p-6 sm:p-8">
          <span aria-hidden className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full border-[12px] border-sw-forest/[0.06]" />
          <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-white text-sw-forest">
            <ShieldCheck className="h-7 w-7" aria-hidden />
          </span>
          <h2 className="relative mt-5 text-xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub.pharm.ver.t')}</h2>
          <p className="relative mt-2 text-base leading-relaxed text-sw-muted">{t('pub.pharm.ver.d')}</p>
        </div>
      </div>
      <FaqBlock t={t} prefix="pub.pharm" n={5} />
      <CrossLink text={t('pub.pharm.cross')} href="/medicines" label={t('pub.pharm.cross.l')} />
    </section>
  )
}

export function DoctorsSectionView({ t }: { t: TFunc }) {
  return (
    <section className={SECTION}>
      <PageHero
        t={t} icon={Stethoscope} badge={t('pub.doc.badge')} title={t('pub.doc.title')} sub={t('pub.doc.sub')}
        chips={[t('pub.doc.f1t'), t('pub.doc.f3t'), t('pub.doc.f2t')]}
      >
        <div className="mt-7"><CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/app/doctors', label: t('pub.doc.cta1') }} secondary={{ href: '/labs', label: t('pub.doc.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="doctors" heading={t('pub.dir.doctors')} />
      <Features t={t} prefix="pub.doc" icons={[CalendarCheck, FileText, FlaskConical, Stethoscope]} />
      <FaqBlock t={t} prefix="pub.doc" n={5} />
      <CrossLink text={t('pub.doc.cross')} href="/medicines" label={t('pub.doc.cross.l')} />
    </section>
  )
}

export function LabsSectionView({ t }: { t: TFunc }) {
  return (
    <section className={SECTION}>
      <PageHero
        t={t} icon={FlaskConical} badge={t('pub.lab.badge')} title={t('pub.lab.title')} sub={t('pub.lab.sub')}
        chips={[t('pub.doc.f2t'), t('pub.doc.f3t'), t('pub.hero.badge')]}
      >
        <div className="mt-7"><CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/app/labs', label: t('pub.lab.cta1') }} secondary={{ href: '/doctors', label: t('pub.lab.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="labs" heading={t('pub.dir.labs')} />
      <CrossLink text={t('pub.doc.cross')} href="/medicines" label={t('pub.doc.cross.l')} />
    </section>
  )
}

export function HelpSectionView({ t }: { t: TFunc }) {
  const cards = [
    { href: '/medicines', n: 1, icon: Pill, tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest' },
    { href: '/pharmacies', n: 2, icon: Store, tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
    { href: '/doctors', n: 3, icon: Stethoscope, tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-white text-sw-forest' },
  ]
  return (
    <section className={SECTION}>
      <PageHero
        t={t} icon={LifeBuoy} badge={t('pub.help.badge')} title={t('pub.help.title')} sub={t('pub.help.sub')}
        chips={[t('pub.help.card1.t'), t('pub.help.card2.t'), t('pub.help.card3.t')]}
      >
        <div className="mt-7"><CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/app/support', label: t('pub.help.cta1') }} secondary={{ href: '/login', label: t('pub.help.cta2') }} /></div>
      </PageHero>


      <h2 className="mt-14 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:mt-20 sm:text-4xl">{t('pub6.help.topics')}</h2>
      <div className="mt-7 grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            prefetch={false}
            className={`group pressable relative overflow-hidden rounded-sheet p-6 outline-none transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${c.tone}`}
          >
            <span aria-hidden className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full border-[12px] border-current opacity-[0.07]" />
            <span className={`relative flex h-14 w-14 items-center justify-center rounded-full ${c.chip}`}>
              <c.icon className="h-7 w-7" aria-hidden />
            </span>
            <span className="relative mt-5 flex items-start justify-between gap-3">
              <span className="text-xl font-bold tracking-[-0.01em]">{t(`pub.help.card${c.n}.t`)}</span>
              <ArrowUpRight className="mt-1 h-5 w-5 shrink-0 transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" aria-hidden />
            </span>
            <span className={`relative mt-1.5 block text-base leading-relaxed ${c.sub}`}>{t(`pub.help.card${c.n}.d`)}</span>
          </Link>
        ))}
      </div>

      <h2 className="mt-14 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:mt-20 sm:text-4xl">{t('pub.help.faq.title')}</h2>
      <div className="mt-7 max-w-3xl"><FaqList items={faqs(t, 'pub.help', 9)} /></div>

      <div className="relative mt-10 overflow-hidden rounded-sheet p-6 text-white sm:p-8" style={panelStyle}>
        <span aria-hidden className="sw-ghost pointer-events-none absolute bottom-2 end-4 select-none text-[6rem] font-extrabold leading-none tracking-[-0.03em] text-white/10" data-ghost="Swasth." />
        <h2 className="relative text-2xl font-semibold tracking-[-0.01em]">{t('pub6.help.still')}</h2>
        <p className="relative mt-2 max-w-2xl text-base leading-relaxed text-sw-cream/85">{t('pub6.help.stillD')}</p>
        <div className="relative mt-6">
          <CtaRow loginNote={t('pub.loginNeeded')} primary={{ href: '/app/support', label: t('pub.help.cta1') }} secondary={{ href: '/login', label: t('pub.help.cta2') }} />
        </div>
      </div>
    </section>
  )
}

export function AccessibilitySectionView({ t }: { t: TFunc }) {
  const ledger = (prefix: string, n: number, kind: 'done' | 'limit') => (
    <ul className="mt-5 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className={`flex items-start gap-3.5 px-5 py-4 text-base leading-relaxed text-sw-ink sm:px-6 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
          <span
            aria-hidden
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              kind === 'done' ? 'bg-sw-forest text-sw-lime' : 'bg-sw-mint text-sw-forest'
            }`}
          >
            {kind === 'done' ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          </span>
          <span className="min-w-0 flex-1">{t(`${prefix}${i + 1}`)}</span>
          <span aria-hidden className="shrink-0 text-sm font-extrabold tabular-nums text-sw-olive">{String(i + 1).padStart(2, '0')}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <section className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-6 sm:py-16">
      <p className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-4 py-2 text-sm font-bold text-sw-forest">
        <span aria-hidden>✦</span><Accessibility className="h-4 w-4" aria-hidden /> {t('pub.a11y.badge')}
      </p>
      <h1 className="sw-home-title mt-5 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-5xl">{t('pub.a11y.title')}</h1>
      <div className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-7">
        <p className="text-lg leading-relaxed text-sw-muted">
          {t('pub.a11y.intro', { standard: 'WCAG 2.2 Level AA' }).split('WCAG 2.2 Level AA')[0]}
          <strong className="text-sw-forest">WCAG 2.2 Level AA</strong>
          {t('pub.a11y.intro', { standard: 'WCAG 2.2 Level AA' }).split('WCAG 2.2 Level AA')[1]}
        </p>
        <p className="mt-4 border-t border-sw-hairline pt-4 text-base leading-relaxed text-sw-muted">
          <strong className="text-sw-forest">{t('pub.a11y.honest.t')}</strong> {t('pub.a11y.honest.d')}
        </p>
      </div>
      <h2 className="mt-12 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest">{t('pub.a11y.done.t')}</h2>
      {ledger('pub.a11y.done', 6, 'done')}
      <h2 className="mt-12 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest">{t('pub.a11y.limits.t')}</h2>
      {ledger('pub.a11y.limit', 4, 'limit')}
      <h2 className="mt-12 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest">{t('pub.a11y.report.t')}</h2>
      <div className="relative mt-5 overflow-hidden rounded-sheet bg-sw-mint p-6 sm:p-7">
        <span aria-hidden className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full border-[12px] border-sw-forest/[0.06]" />
        <p className="relative text-base leading-relaxed text-sw-ink">{t('pub.a11y.report.d')}</p>
        <ul className="relative mt-4 space-y-1 text-base leading-relaxed text-sw-muted">
          <li>
            {t('pub.a11y.report.email')}{' '}
            <Link href="/legal/accessibility" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline underline-offset-4">{t('pub.foot.accessibility')}</Link>{' '}
            {t('pub.a11y.report.subject')}
          </li>
          <li>
            {t('pub.a11y.report.support')}{' '}
            <Link href="/help" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline underline-offset-4">{t('pub.a11y.report.help')}</Link>.
          </li>
        </ul>
      </div>
      <p className="mt-10 text-base text-sw-muted">
        {t('pub.a11y.updated')}{' '}
        <Link href="/legal/accessibility" className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline underline-offset-4">{t('pub.foot.accessibility')}</Link>.
      </p>
    </section>
  )
}
