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
  PhoneCall, Pill, Search, ShieldCheck, Stethoscope, Store, Wallet, type LucideIcon,
} from 'lucide-react'
import type { TFunc } from './server-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { CtaRow, FaqList } from './_components'
import { PublicDirectoryLazy } from './directory-lazy'
import { supportContact } from '@/lib/legal-entity'
import { HelpFaqSearch } from './help-faq-search'

type T = TFunc
const faqs = (t: T, prefix: string, indices: number[]) =>
  indices.map((i) => ({ q: t(`${prefix}.faq${i}.q`), a: t(`${prefix}.faq${i}.a`) }))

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
        <h1 className="sw-home-title mt-4 text-3xl font-bold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{title}</h1>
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
        <h1 className="sw-home-title mt-5 max-w-3xl text-3xl font-bold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{title}</h1>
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

function Features({ t, prefix, icons, heading, layout = 'bento', eyebrow }: {
  t: T; prefix: string; icons: LucideIcon[]; heading?: string
  /** Eyebrow text; pass '' to drop the "Services" eyebrow entirely
   *  so sibling pages do not all open the section identically. */
  eyebrow?: string
  /** Composition varies per page so siblings do not read as one
   *  template: bento (medicines), ledger rows (pharmacies),
   *  equal grid (doctors), numbered steps (labs). */
  layout?: 'bento' | 'ledger' | 'grid' | 'steps'
}) {
  if (layout === 'ledger' || layout === 'steps') {
    return (
      <>
        <div className="mt-14 sm:mt-20">
          {eyebrow === '' ? null : <Eyebrow>{eyebrow ?? t('pub2.svc.eyebrow')}</Eyebrow>}
          <h2 className="mt-3 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{heading ?? t('pub6.feat.title')}</h2>
        </div>
        <ol className="mt-7 overflow-hidden rounded-card border border-sw-hairline bg-sw-card">
          {icons.map((Icon, i) => (
            <li key={i} className={`flex items-start gap-4 px-5 py-5 sm:px-7 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                {layout === 'steps' ? <span className="text-base font-bold">{i + 1}</span> : <Icon className="h-6 w-6" aria-hidden />}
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
        {eyebrow === '' ? null : <Eyebrow>{eyebrow ?? t('pub2.svc.eyebrow')}</Eyebrow>}
        <h2 className="mt-3 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{heading ?? t('pub6.feat.title')}</h2>
      </div>
      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        {icons.map((Icon, i) => {
          const c = FEATURE_TONES[i % FEATURE_TONES.length]
          return (
            <article
              key={i}
              className={`relative overflow-hidden rounded-card p-6 sm:p-7 ${c.tone} ${layout === 'bento' && (i === 0 || i === icons.length - 1) ? 'sm:col-span-2' : ''}`}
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

function FaqBlock({ t, prefix, indices, layout = 'rail', headingKey }: {
  t: T; prefix: string; indices: number[]
  /** Page-specific heading (re-audit 6: "Common questions" on every
   *  page was the clearest template tell). Falls back to the generic. */
  headingKey?: string
  /** Composition varies per page (re-audit 5 template skeleton):
   *  rail = heading rail left (medicines/doctors), stack = heading
   *  above a narrower column (pharmacies), wide = heading row with
   *  help link opposite, list full width (labs). */
  layout?: 'rail' | 'stack' | 'wide'
}) {
  const heading = (
    <h2 className="text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{t(headingKey ?? 'pub.common.faq')}</h2>
  )
  const helpLink = (
    <Link href="/help" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
      {t('pub.foot.helpFaq')}
    </Link>
  )
  if (layout === 'stack') {
    return (
      <div className="mt-14 max-w-3xl sm:mt-20">
        {heading}
        <div className="mt-6"><FaqList items={faqs(t, prefix, indices)} /></div>
        <p className="mt-5">{helpLink}</p>
      </div>
    )
  }
  if (layout === 'wide') {
    return (
      <div className="mt-14 sm:mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          {heading}
          {helpLink}
        </div>
        <div className="mt-6"><FaqList items={faqs(t, prefix, indices)} /></div>
      </div>
    )
  }
  // Desktop: heading rail left, questions fill the rest — the old
  // left-column-only list left the right half empty on every page.
  return (
    <div className="mt-14 grid gap-6 sm:mt-20 lg:grid-cols-12 lg:gap-12">
      <div className="lg:col-span-4">
        {heading}
        <p className="mt-4">{helpLink}</p>
      </div>
      <div className="lg:col-span-8"><FaqList items={faqs(t, prefix, indices)} /></div>
    </div>
  )
}

/** Directory island with the strings its matched skeleton needs. */
function Directory({ t, kind, heading }: { t: T; kind: 'medicines' | 'doctors' | 'pharmacies' | 'labs'; heading: string }) {
  return (
    <PublicDirectoryLazy
      kind={kind}
      heading={heading}
      note={kind === 'medicines' ? t('pub.dir.medNote') : undefined}
      searchLabel={t('common.search')}
      loadingLabel={t('common.loading')}
      ctaLabel={t('pub.nav.openApp')}
      loginNote={t('pub.loginNeeded')}
    />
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
  const support = supportContact()
  const cls = tone === 'dark' ? 'text-sw-cream/85' : 'text-sw-muted'
  const linkCls = tone === 'dark' ? 'text-sw-lime' : 'text-sw-forest'
  if (support.published) {
    return (
      <p className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-base leading-relaxed ${cls}`}>
        {support.email ? (
          <a href={`mailto:${support.email}`} className={`pressable inline-flex min-h-12 items-center break-all rounded-full font-bold underline underline-offset-4 ${linkCls}`}>{support.email}</a>
        ) : null}
        {support.phone ? (
          <a href={`tel:${support.phoneHref}`} className={`pressable inline-flex min-h-12 items-center whitespace-nowrap rounded-full font-bold underline underline-offset-4 ${linkCls}`}>{support.phone}</a>
        ) : null}
        {support.hours ? <span>{support.hours}</span> : null}
      </p>
    )
  }
  return <p className={`max-w-2xl text-base leading-relaxed ${cls}`}>{t('pub6.contact.noPublic')}</p>
}

const SECTION = 'mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8'

export function MedicinesSectionView({ t }: { t: TFunc }) {
  // Strip hero (no dark checklist panel): search-first page, the
  // directory is the hero's job. Chips become a quiet trust row.
  return (
    <section className={SECTION}>
      {/* Strip hero + catalogue card filling the desktop right half
          (was empty, re-audit 5): the full A–Z index is the useful
          next step beside the search-first copy. */}
      <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 lg:col-span-7">
          <PageHero variant="strip" icon={Pill} badge={t('pub.med.badge')} title={t('pub.med.title')} sub={t('pub.med.sub')}>
            <div className="mt-7"><CtaRow primary={{ href: '/app/medicines', label: t('pub.med.cta1') }} secondary={{ href: '/app/requests/new', label: t('pub.med.cta2') }} /></div>
            <ul className="mt-6 flex flex-wrap gap-2">
              {[t('pub6.hero.sentChip'), t('pub6.hero.replyChip'), t('pub2.check2')].map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                  <Check className="h-4 w-4 shrink-0" aria-hidden /> {c}
                </li>
              ))}
            </ul>
          </PageHero>
        </div>
        <aside className="rounded-sheet bg-sw-mint p-6 dark:bg-white/5 sm:p-7 lg:col-span-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sw-card text-sw-forest">
            <Search className="h-6 w-6" aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub.cat.all')}</h2>
          <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('pub.cat.searchScope')}</p>
          <Link href="/medicines/all" prefetch={false} className="pressable mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
            {t('pub.cat.all')} <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
          </Link>
        </aside>
      </div>
      <Directory t={t} kind="medicines" heading={t('pub.dir.medicines')} />
      <Features t={t} prefix="pub.med" eyebrow="" heading={t('pub7.feat.med')} icons={[Search, BellRing, FileUp, Mic]} />
      <TrustLedger title={t('pub.med.rx.t')} text={t('pub.med.rx.d')} />
      <CrossLink text={t('pub.med.cross')} href="/pharmacies" label={t('pub.med.cross.l')} />
      <FaqBlock t={t} prefix="pub.med" indices={[1, 2, 4, 5]} headingKey="pub7.faq.med" />
    </section>
  )
}

export function PharmaciesSectionView({ t }: { t: TFunc }) {
  const steps = t('reg.steps').split('·').map((s) => s.trim().replace(/^\d+\.\s*/, '')).filter(Boolean)
  // Partner-facing order: how joining works first, directory after.
  return (
    <section className={SECTION}>
      <PageHero
        icon={Store} badge={t('pub.pharm.badge')} title={t('pub.pharm.title')} sub={t('pub.pharm.sub')}
        chips={[t('pub2.check2'), t('pub2.check3')]}
      >
        <div className="mt-7">{/* One hero CTA here: the directory below is the browse path (CTA count varies per page, re-audit 6). */}
          <CtaRow primary={{ href: '/partner-apply?role=PHARMACY', label: t('pub.pharm.cta1') }} secondary={{ href: '/medicines', label: t('pub.pharm.cross.l') }} /></div>
      </PageHero>
      <div className="mt-10 grid gap-4 sm:mt-14 lg:grid-cols-[1.4fr_1fr]">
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
      {/* Patient/partner clarity (report §4): this list is the
          verified network, not live stock — patients send a request
          and pharmacies reply; partners register above. */}
      <p className="mt-10 max-w-3xl text-base leading-relaxed text-sw-muted sm:mt-14">{t('pub.pharm.faq5.a')}</p>
      <Directory t={t} kind="pharmacies" heading={t('pub.dir.pharmacies')} />
      <Features t={t} prefix="pub.pharm" layout="ledger" icons={[BellRing, Boxes, ClipboardList, Wallet]} heading={t('pub.pharm.ben.title')} />
      <FaqBlock t={t} prefix="pub.pharm" indices={[1, 2, 3]} layout="stack" headingKey="pub7.faq.pharm" />
    </section>
  )
}

export function DoctorsSectionView({ t }: { t: TFunc }) {
  // Strip hero + light emergency alert (phone icon, tap-to-call 112)
  // instead of the dark checklist panel with a check icon.
  return (
    <section className={SECTION}>
      <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 lg:col-span-7">
          <PageHero variant="strip" icon={Stethoscope} badge={t('pub.doc.badge')} title={t('pub.doc.title')} sub={t('pub.doc.sub')}>
            <div className="mt-7"><CtaRow primary={{ href: '/app/doctors', label: t('pub.doc.cta1') }} /></div>
          </PageHero>
        </div>
        <aside className="rounded-sheet border border-sw-olive/40 bg-sw-mint/70 p-6 dark:bg-white/5 sm:p-7 lg:col-span-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
            <PhoneCall className="h-6 w-6" aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub.doc.em.t')}</h2>
          <p className="mt-2 text-base leading-relaxed text-sw-ink">{t('pub.doc.em.d', { number: '112' })}</p>
          <a href="tel:112" className="pressable mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
            <PhoneCall className="h-5 w-5" aria-hidden /> 112
          </a>
          {/* Medicine cross-link lives here now (was a bottom card):
              fills the aside and varies the page skeleton. */}
          <div className="mt-6 border-t border-sw-olive/30 pt-5">
            <p className="text-base leading-relaxed text-sw-ink">{t('pub.doc.cross')}</p>
            <Link href="/medicines" prefetch={false} className="pressable mt-3 inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              {t('pub.doc.cross.l')} <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Link>
          </div>
        </aside>
      </div>
      <Features t={t} prefix="pub.doc" layout="grid" eyebrow="" heading={`${t('pub2.svc.title')} ${t('pub2.svc.accent')}`} icons={[CalendarCheck, FileText, FlaskConical, Stethoscope]} />
      <Directory t={t} kind="doctors" heading={t('pub.dir.doctors')} />
      <FaqBlock t={t} prefix="pub.doc" indices={[1, 2, 4, 5]} headingKey="pub7.faq.doc" />
    </section>
  )
}

export function LabsSectionView({ t }: { t: TFunc }) {
  // Dark panel stays here (before-you-book checklist); directory
  // first, then the booking-to-report steps, no cross-link card.
  return (
    <section className={SECTION}>
      <PageHero
        icon={FlaskConical} badge={t('pub.lab.badge')} title={t('pub.lab.title')} sub={t('pub.lab.sub')}
        aside={{ title: t('pub.lab.before.t'), items: [t('pub.lab.before1'), t('pub.lab.before2'), t('pub.lab.before3')] }}
      >
        <div className="mt-7"><CtaRow primary={{ href: '/app/labs', label: t('pub.lab.cta1') }} secondary={{ href: '/doctors', label: t('pub.lab.cta2') }} /></div>
      </PageHero>
      <Directory t={t} kind="labs" heading={t('pub.dir.labs')} />
      <Features t={t} prefix="pub.lab" layout="steps" eyebrow="" heading={t('pub7.feat.lab')} icons={[Search, FlaskConical, FileText, ClipboardList]} />
      <FaqBlock t={t} prefix="pub.lab" indices={[1, 2, 3, 5]} layout="wide" headingKey="pub7.faq.lab" />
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
      {/* Hero right half filled with the still-need-help card (was
          empty); the old bottom dark panel is gone. */}
      <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 lg:col-span-7">
          <PageHero variant="strip" icon={LifeBuoy} badge={t('pub.help.badge')} title={t('pub.help.title')} sub={t('pub.help.sub')}>
            <div className="mt-7"><CtaRow primary={{ href: '/app/support', label: t('pub.help.cta1') }} secondary={{ href: '/login', label: t('pub.help.cta2') }} /></div>
          </PageHero>
        </div>
        <aside className="space-y-4 lg:col-span-5">
          {/* Emergency first (report §4): help must not bury 112. */}
          <div className="rounded-sheet border border-sw-olive/40 bg-sw-mint/70 p-6 dark:bg-white/5 sm:p-7">
            <h2 className="text-xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub.help.em.t')}</h2>
            <p className="mt-2 text-base leading-relaxed text-sw-ink">{t('pub.help.em.d', { number: '112' })}</p>
            <a href="tel:112" className="pressable mt-4 inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
              <PhoneCall className="h-5 w-5" aria-hidden /> 112
            </a>
          </div>
          <div className="rounded-sheet bg-sw-mint p-6 dark:bg-white/5 sm:p-7">
          <h2 className="text-xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub6.help.still')}</h2>
          <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('pub6.help.stillD')}</p>
          <div className="mt-3"><ContactHonesty t={t} /></div>
          </div>
        </aside>
      </div>

      <h2 className="mt-14 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:mt-20 sm:text-2xl">{t('pub6.help.topics')}</h2>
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

      <div className="mt-14 grid gap-6 sm:mt-20 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2 className="text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{t('pub.help.faq.title')}</h2>
        </div>
        <div className="min-w-0 lg:col-span-8">
          <HelpFaqSearch
            items={faqs(t, 'pub.help', [1, 2, 3, 4, 5, 6, 7, 8, 9])}
            searchLabel={t('common.search')}
            clearLabel={t('v6.doc.common.clearSearch')}
            noResultsLabel={t('pub.dir.empty')}
            showingLabel={(shown, total) => {
              const v = t('pub.dir.showing', { shown, total })
              return v === 'pub.dir.showing' ? `Showing ${shown} of ${total}` : v
            }}
          />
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
      <h1 className="sw-home-title mt-5 max-w-3xl text-3xl font-bold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{t('pub.a11y.title')}</h1>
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
      <h2 className="mt-12 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{t('pub.a11y.done.t')}</h2>
      {ledger('pub.a11y.done', 6, 'done')}
      <h2 className="mt-12 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{t('pub.a11y.limits.t')}</h2>
      {ledger('pub.a11y.limit', 4, 'limit')}
      <h2 className="mt-12 text-xl font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest sm:text-2xl">{t('pub.a11y.report.t')}</h2>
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
