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
import { legalEntityDetails } from '@/lib/legal-entity'

type T = TFunc
const faqs = (t: T, prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ q: t(`${prefix}.faq${i + 1}.q`), a: t(`${prefix}.faq${i + 1}.a`) }))

const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage: 'linear-gradient(160deg, #0d443c 0%, var(--sw-forest) 55%, var(--sw-forest-deep) 100%)',
}

/** Editorial page hero: copy left, forest vignette right (feature
 *  chips floating over ghost wordmark). Compact strip on phone. */
function PageHero({
  icon: Icon, badge, title, sub, chips, aside, children, variant = 'panel',
}: {
  icon: LucideIcon; badge: string; title: string; sub: string
  chips?: string[]
  /** Useful right-column content (emergency card, before-you-book)
   *  instead of a checklist — doctors/labs heroes used to leave the
   *  right half empty (re-audit round 3). */
  aside?: { title: string; items: string[] }; children?: React.ReactNode
  /** 'strip' = full-width copy, no forest panel. Alternating the two
   *  keeps sibling pages from reading as one template (re-audit). */
  variant?: 'panel' | 'strip'
}) {
  if (variant === 'strip') {
    return (
      <div className="max-w-3xl">
        <p className="flex items-center gap-2 text-sm font-bold text-sw-olive">
          <Icon className="h-5 w-5" aria-hidden /> {badge}
        </p>
        <h1 className="sw-home-title mt-4 text-4xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-5xl">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-sw-muted">{sub}</p>
        {children}
      </div>
    )
  }
  return (
    <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
      <div className="min-w-0 lg:col-span-7">
        <p className="flex items-center gap-2 text-sm font-bold text-sw-olive">
          <Icon className="h-5 w-5" aria-hidden /> {badge}
        </p>
        <h1 className="sw-home-title mt-5 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-sw-muted">{sub}</p>
        {children}
      </div>
      <div className="relative overflow-hidden rounded-sheet p-5 shadow-[0_32px_64px_-40px_rgba(7,42,38,0.8)] sm:p-6 lg:col-span-5" style={panelStyle}>
        <div className="relative mt-2">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
            <Icon className="h-7 w-7" aria-hidden />
          </span>
          {aside ? <h2 className="mt-4 text-xl font-semibold tracking-[-0.01em] text-white">{aside.title}</h2> : null}
          {/* Feature checklist — plain rows, not button-looking chips. */}
          <ul className="mt-2 divide-y divide-white/15">
            {(aside?.items ?? chips ?? []).map((c) => (
              <li key={c} className="flex items-center gap-2.5 py-3 text-base font-semibold leading-snug text-sw-cream">
                <Check className="h-5 w-5 shrink-0 text-sw-lime" aria-hidden /> <span className="min-w-0">{c}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

const FEATURE_TONES = [
  { tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest' },
  { tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
  { tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-card text-sw-forest' },
  { tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
]

function Features({ t, prefix, icons, heading, layout = 'bento' }: {
  t: T; prefix: string; icons: LucideIcon[]; heading?: string
  /** Composition varies per page so siblings do not read as one
   *  template: bento (medicines), ledger rows (pharmacies),
   *  equal grid (doctors), numbered steps (labs). */
  layout?: 'bento' | 'ledger' | 'grid' | 'steps'
}) {
  if (layout === 'ledger' || layout === 'steps') {
    return (
      <>
        <div className="mt-14 sm:mt-20">
          <Eyebrow>{t('pub2.svc.eyebrow')}</Eyebrow>
          <h2 className="mt-3 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{heading ?? t('pub6.feat.title')}</h2>
        </div>
        <ol className="mt-7 overflow-hidden rounded-card border border-sw-hairline bg-sw-card">
          {icons.map((Icon, i) => (
            <li key={i} className={`flex items-start gap-4 px-5 py-5 sm:px-7 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                {layout === 'steps' ? <span className="text-base font-extrabold">{i + 1}</span> : <Icon className="h-6 w-6" aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-lg font-bold tracking-[-0.01em] text-sw-ink">{t(`${prefix}.f${i + 1}t`)}</span>
                <span className="mt-1 block max-w-2xl text-base leading-relaxed text-sw-muted">{t(`${prefix}.f${i + 1}d`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </>
    )
  }
  return (
    <>
      <div className="mt-14 sm:mt-20">
        <Eyebrow>{t('pub2.svc.eyebrow')}</Eyebrow>
        <h2 className="mt-3 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{heading ?? t('pub6.feat.title')}</h2>
      </div>
      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        {icons.map((Icon, i) => {
          const c = FEATURE_TONES[i % FEATURE_TONES.length]
          return (
            <article
              key={i}
              className={`relative overflow-hidden rounded-card p-6 transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] sm:p-7 ${c.tone} ${layout === 'bento' && (i === 0 || i === icons.length - 1) ? 'sm:col-span-2' : ''}`}
            >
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
      className="group mt-8 block overflow-hidden rounded-card border border-sw-hairline bg-sw-card outline-none transition duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
    >
      <RichRow icon={<ArrowUpRight className="h-6 w-6" aria-hidden />} title={label} sub={text} chevron />
    </Link>
  )
}


/** Honest public contact path (re-audit): the published support
 *  email when legal config has one, else a plain statement that no
 *  public email/phone exists yet and support is in-app after login. */
function ContactHonesty({ t, tone = 'light' }: { t: T; tone?: 'light' | 'dark' }) {
  const email = legalEntityDetails().supportEmail
  const cls = tone === 'dark' ? 'text-sw-cream/85' : 'text-sw-muted'
  const linkCls = tone === 'dark' ? 'text-sw-lime' : 'text-sw-forest'
  if (email) {
    return (
      <p className={`text-base leading-relaxed ${cls}`}>
        {t('pub.a11y.report.email')}{' '}
        <a href={`mailto:${email}`} className={`pressable inline-flex min-h-12 items-center break-all rounded-full font-bold underline underline-offset-4 ${linkCls}`}>{email}</a>
      </p>
    )
  }
  return <p className={`max-w-2xl text-base leading-relaxed ${cls}`}>{t('pub6.contact.noPublic')}</p>
}

const SECTION = 'mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8'

export function MedicinesSectionView({ t }: { t: TFunc }) {
  return (
    <section className={SECTION}>
      <PageHero
        icon={Pill} badge={t('pub.med.badge')} title={t('pub.med.title')} sub={t('pub.med.sub')}
        chips={[t('pub6.hero.sentChip'), t('pub6.hero.replyChip'), t('pub2.check2')]}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/app/medicines', label: t('pub.med.cta1') }} secondary={{ href: '/app/requests/new', label: t('pub.med.cta2') }} /></div>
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
        icon={Store} badge={t('pub.pharm.badge')} title={t('pub.pharm.title')} sub={t('pub.pharm.sub')}
        chips={[t('pub2.check2'), t('pub2.check3')]}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/partner-apply?role=PHARMACY', label: t('pub.pharm.cta1') }} secondary={{ href: '/app/pharmacies', label: t('pub.pharm.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="pharmacies" heading={t('pub.dir.pharmacies')} />
      <Features t={t} prefix="pub.pharm" layout="ledger" icons={[BellRing, Boxes, ClipboardList, Wallet]} heading={t('pub.pharm.ben.title')} />
      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <Eyebrow>{t('auth6.reg.next')}</Eyebrow>
          <div className="mt-5">
            <Timeline steps={steps.map((label) => ({ label, state: 'todo' as const }))} />
          </div>
        </div>
        <div className="relative overflow-hidden rounded-sheet bg-sw-mint p-6 sm:p-8">
          <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-sw-card text-sw-forest">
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
        icon={Stethoscope} badge={t('pub.doc.badge')} title={t('pub.doc.title')} sub={t('pub.doc.sub')}
        aside={{ title: t('pub.doc.em.t'), items: [t('pub.doc.em.d', { number: '112' })] }}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/app/doctors', label: t('pub.doc.cta1') }} secondary={{ href: '/labs', label: t('pub.doc.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="doctors" heading={t('pub.dir.doctors')} />
      <Features t={t} prefix="pub.doc" layout="grid" icons={[CalendarCheck, FileText, FlaskConical, Stethoscope]} />
      <FaqBlock t={t} prefix="pub.doc" n={5} />
      <CrossLink text={t('pub.doc.cross')} href="/medicines" label={t('pub.doc.cross.l')} />
    </section>
  )
}

export function LabsSectionView({ t }: { t: TFunc }) {
  return (
    <section className={SECTION}>
      <PageHero
        icon={FlaskConical} badge={t('pub.lab.badge')} title={t('pub.lab.title')} sub={t('pub.lab.sub')}
        aside={{ title: t('pub.lab.before.t'), items: [t('pub.lab.before1'), t('pub.lab.before2'), t('pub.lab.before3')] }}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/app/labs', label: t('pub.lab.cta1') }} secondary={{ href: '/doctors', label: t('pub.lab.cta2') }} /></div>
      </PageHero>
      <PublicDirectoryLazy kind="labs" heading={t('pub.dir.labs')} />
      {/* Lab-specific steps + FAQ (fix round 4): this page used to
          borrow doctor/help cards — digital-prescription and price
          filler that had nothing to do with lab tests. */}
      <Features t={t} prefix="pub.lab" layout="steps" icons={[Search, FlaskConical, FileText, ClipboardList]} />
      <FaqBlock t={t} prefix="pub.lab" n={5} />
      <CrossLink text={t('pub.lab.cross')} href="/doctors" label={t('pub.lab.cross.l')} />
    </section>
  )
}

export function HelpSectionView({ t }: { t: TFunc }) {
  const cards = [
    { href: '/medicines', n: 1, icon: Pill, tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest' },
    { href: '/pharmacies', n: 2, icon: Store, tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
    { href: '/doctors', n: 3, icon: Stethoscope, tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-card text-sw-forest' },
  ]
  return (
    <section className={SECTION}>
      <PageHero
        variant="strip"
        icon={LifeBuoy} badge={t('pub.help.badge')} title={t('pub.help.title')} sub={t('pub.help.sub')}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/app/support', label: t('pub.help.cta1') }} secondary={{ href: '/login', label: t('pub.help.cta2') }} /></div>
      </PageHero>


      <h2 className="mt-14 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:mt-20 sm:text-4xl">{t('pub6.help.topics')}</h2>
      <div className="mt-7 grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            prefetch={false}
            className={`group pressable relative overflow-hidden rounded-card p-6 outline-none transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${c.tone}`}
          >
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
        <h2 className="relative text-2xl font-semibold tracking-[-0.01em]">{t('pub6.help.still')}</h2>
        <p className="relative mt-2 max-w-2xl text-base leading-relaxed text-sw-cream/85">{t('pub6.help.stillD')}</p>
        <div className="relative mt-3"><ContactHonesty t={t} tone="dark" /></div>
        <div className="relative mt-6">
          <CtaRow tone="dark" primary={{ href: '/app/support', label: t('pub.help.cta1') }} />
        </div>
      </div>
    </section>
  )
}

export function AccessibilitySectionView({ t }: { t: TFunc }) {
  const ledger = (prefix: string, n: number, kind: 'done' | 'limit') => (
    <ul className="mt-5 overflow-hidden rounded-card border border-sw-hairline bg-sw-card">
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
        </li>
      ))}
    </ul>
  )
  return (
    <section className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-6 sm:py-16">
      <p className="flex items-center gap-2 text-sm font-bold text-sw-olive">
        <Accessibility className="h-5 w-5" aria-hidden /> {t('pub.a11y.badge')}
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
        <p className="relative text-base leading-relaxed text-sw-ink">{t('pub.a11y.report.d')}</p>
        <div className="relative mt-4 space-y-3">
          <ContactHonesty t={t} />
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link href="/app/support" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">{t('pub.help.cta1')}</Link>
            <Link href="/help" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">{t('pub.a11y.report.help')}</Link>
          </p>
        </div>
      </div>
      <p className="mt-10 text-base text-sw-muted">
        {t('pub.a11y.updated')}{' '}
        <Link href="/legal/accessibility" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline underline-offset-4">{t('pub.a11y.legalLink')}</Link>.
      </p>
    </section>
  )
}
