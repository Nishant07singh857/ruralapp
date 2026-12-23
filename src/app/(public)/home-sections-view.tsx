// Homepage — showcase §1 structure bilkul: cream field, eyebrow,
// bold headline with olive accent phrase, pill search with lime
// arrow chip, mint trust pills, editorial forest panel, then steps +
// forest partner card. v6 richness pass: the hero panel is now a
// living product vignette (request → reply → pharmacist check, all
// copy from existing keys, no invented names/prices/ratings),
// floating trust chips with subtle motion, intro statement band,
// steps as a Timeline, varied service cards, trust ledger, partner
// RichRows, editorial stories + final CTA. No bottom widget, ever.
import Link from 'next/link'
import {
  ArrowUpRight, CalendarCheck, Check, FlaskConical, HeartPulse, Mic,
  Pill, Search, ShieldCheck, Stethoscope, Store, Truck,
} from 'lucide-react'
import type { TFunc } from './server-t'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'
import { RichRow } from '@/components/design/rich-row'
import { SectionHeader } from '@/components/design/section-header'
import { Sticker } from '@/components/design/sticker'
import { Timeline } from '@/components/design/timeline'
import { FaqList } from './_components'

const wrap = 'mx-auto w-full max-w-[80rem] px-5 sm:px-6 lg:px-8'
// Editorial panel standing in for photography: deep forest, fine dot
// grid, oversized ghost wordmark. Real photography replaces it later.
const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage:
    'radial-gradient(rgba(232,196,118,0.20) 1px, transparent 1px), radial-gradient(42rem 24rem at 85% -10%, rgba(198,146,42,0.28), transparent 60%), linear-gradient(155deg, #0e463f 0%, var(--sw-forest) 45%, var(--sw-forest-deep) 100%)',
  backgroundSize: '22px 22px, 100% 100%, 100% 100%',
}
const floatCls = ''

export function HomeSectionsView({ t }: { t: TFunc }) {
  const steps = [
    { n: '01', title: t('pub.step1.t').replace(/^\d+\.\s*/, ''), text: t('pub.step1.d') },
    { n: '02', title: t('pub.step2.t').replace(/^\d+\.\s*/, ''), text: t('pub.step2.d') },
    { n: '03', title: t('pub2.step3.t'), text: t('pub2.step3.d') },
  ]
  const why = [
    { icon: ShieldCheck, title: t('pub2.why1.t'), text: t('pub2.why1.d'), tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest', ghost: 'text-white/10' },
    { icon: Search, title: t('pub2.why2.t'), text: t('pub2.why2.d'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', ghost: 'text-sw-forest/[0.07]' },
    { icon: Mic, title: t('pub2.why3.t'), text: t('pub2.why3.d'), tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-forest/80', chip: 'bg-white text-sw-forest', ghost: 'text-sw-forest/[0.07]' },
  ]
  const checks = [t('pub2.check1'), t('pub2.check2'), t('pub2.check3'), t('pub2.check4')]
  const services = [
    { icon: Pill, title: t('pub2.svc.med.t'), text: t('pub2.svc.med.d'), href: '/medicines', linkLabel: t('pub.hero.search'), tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest', wide: true },
    { icon: Stethoscope, title: t('pub2.svc.doc.t'), text: t('pub2.svc.doc.d'), href: '/doctors', linkLabel: t('pub.svc3.l'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', wide: false },
    { icon: FlaskConical, title: t('pub2.svc.lab.t'), text: t('pub.svc4.d'), href: '/labs', linkLabel: t('pub.svc4.l'), tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-forest/80', chip: 'bg-white text-sw-forest', wide: false },
    { icon: HeartPulse, title: t('pub2.svc.plan.t'), text: t('pub2.svc.plan.d'), href: '/app', linkLabel: t('pub2.svc.plan.l'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', wide: false },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))
  const trustPills = [t('pub.hero.badge'), t('pub.trust.rx').replace(/^✓\s*/, ''), t('pub.trust.voice').replace(/^✓\s*/, '')]
  const categories = [
    { icon: Pill, label: t('pub2.nav.medicines'), sub: t('pub6.cat.med.d'), href: '/medicines', tone: 'bg-sw-forest text-white', subTone: 'text-sw-cream/75', chip: 'bg-sw-lime text-sw-forest', width: 'basis-[11.5rem]' },
    { icon: Stethoscope, label: t('pub2.nav.doctors'), sub: t('pub6.cat.doc.d'), href: '/doctors', tone: 'bg-sw-mint text-sw-forest', subTone: 'text-sw-forest/80', chip: 'bg-white text-sw-forest', width: 'basis-[10.5rem]' },
    { icon: FlaskConical, label: t('pub2.nav.lab'), sub: t('pub6.cat.lab.d'), href: '/labs', tone: 'bg-white text-sw-forest', subTone: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', width: 'basis-[10.5rem]' },
    { icon: Store, label: t('pub.nav.pharmacy'), sub: t('pub6.cat.pharm.d'), href: '/pharmacies', tone: 'bg-sw-sage text-sw-forest', subTone: 'text-sw-forest/80', chip: 'bg-sw-forest text-sw-lime', width: 'basis-[10.5rem]' },
  ]
  const partners = [
    { icon: Store, label: t('reg.role.pharmacy'), sub: t('pub6.partner.med.d'), href: '/partner-apply?role=PHARMACY' },
    { icon: Stethoscope, label: t('reg.role.doctor'), sub: t('pub6.partner.doc.d'), href: '/partner-apply?role=DOCTOR' },
    { icon: FlaskConical, label: t('reg.role.lab'), sub: t('pub6.partner.lab.d'), href: '/partner-apply?role=LAB' },
    { icon: Truck, label: t('reg.role.delivery'), sub: t('pub6.partner.del.d'), href: '/partner-apply?role=DELIVERY' },
    { icon: HeartPulse, label: t('reg.role.asha'), sub: t('pub6.partner.asha.d'), href: '/partner-apply?role=ASHA' },
  ]

  return (
    <div className="bg-sw-cream text-sw-ink">
      {/* HERO — showcase §1: cream, asymmetric 7/5, pill search */}
      <section className={`${wrap} pb-10 pt-10 sm:pb-14 sm:pt-16 lg:pb-20 lg:pt-24`}>
        <div className="grid items-center gap-9 lg:grid-cols-12 lg:gap-14">
          <div className="min-w-0 lg:col-span-7">
            <Eyebrow className="text-sm tracking-[0.06em] min-[430px]:tracking-[0.14em]">{t('pub2.hero.eyebrow')}</Eyebrow>
            <h1 className="sw-home-title mt-5 max-w-[12ch] text-[2.5rem] font-semibold leading-[1.04] tracking-[-0.015em] text-sw-ink sm:mt-6 sm:max-w-[13ch] sm:text-6xl sm:leading-[1.05] lg:text-[4.5rem]">
              {t('pub2.hero.title')} <span className="text-sw-olive italic">{t('pub2.hero.accent')}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-[1.6] text-sw-muted sm:mt-7 sm:text-xl sm:leading-[1.6]">
              <span className="sm:hidden">{t('pub2.hero.mobileSub')}</span>
              <span className="hidden sm:inline">{t('pub.hero.sub')}</span>
            </p>
            <form
              action="/medicines/all"
              method="get"
              role="search"
              className="group mt-6 flex min-h-16 max-w-lg items-center gap-3 rounded-full border border-sw-hairline bg-sw-card py-2 pe-2 ps-5 shadow-[0_24px_48px_-28px_rgba(11,59,54,0.55),0_2px_8px_rgba(11,59,54,0.06)] transition duration-200 ease-out focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40 sm:mt-8 sm:min-h-14 sm:py-1.5 sm:pe-1.5 sm:ps-6"
            >
              <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
              <label className="sr-only" htmlFor="home-medicine-search">{t('pub.hero.search')}</label>
              <input
                id="home-medicine-search"
                name="q"
                type="search"
                placeholder={t('pub2.hero.searchPh')}
                className="min-w-0 flex-1 bg-transparent text-base font-semibold text-sw-ink outline-none placeholder:text-sw-muted"
              />
              <button
                type="submit"
                aria-label={t('common.search')}
                className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest outline-none transition-transform duration-200 ease-out hover:translate-x-0.5 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 rtl:hover:-translate-x-0.5"
              >
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </button>
            </form>
            <ul className="sw-phone-rail -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:mt-6 sm:flex-wrap sm:overflow-visible sm:px-0" aria-label={t('pub.hero.badge')}>
              {trustPills.map((x) => (
                <li key={x} className="inline-flex min-h-12 max-w-[85vw] shrink-0 items-center gap-1.5 rounded-full bg-sw-mint px-4 text-sm font-bold leading-snug text-sw-forest sm:max-w-none">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> {x}
                </li>
              ))}
            </ul>
            {/* Phone-only task rail: thumb-first entry points, varied
                editorial cards with a peek of the next one. */}
            <nav aria-label={t('pub2.hero.categories')} className="sw-phone-rail -mx-5 mt-7 flex gap-3 overflow-x-auto px-5 pb-1 sm:hidden">
              {categories.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  prefetch={false}
                  className={`pressable relative flex min-h-36 shrink-0 flex-col justify-between overflow-hidden rounded-card border border-sw-hairline p-4 outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${c.width} ${c.tone}`}
                >
                  <span aria-hidden className="pointer-events-none absolute -end-6 -top-6 h-20 w-20 rounded-full border-[10px] border-current opacity-10" />
                  <span className={`relative flex h-11 w-11 items-center justify-center rounded-full ${c.chip}`}>
                    <c.icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="relative mt-4">
                    <span className="flex items-end justify-between gap-2">
                      <span className="text-lg font-bold leading-tight tracking-[-0.01em]">{c.label}</span>
                      <ArrowUpRight className="h-5 w-5 shrink-0 rtl:-scale-x-100" aria-hidden />
                    </span>
                    <span className={`mt-1 block text-sm leading-snug ${c.subTone}`}>{c.sub}</span>
                  </span>
                </Link>
              ))}
            </nav>
          </div>

          {/* Editorial panel as a living product vignette: the request
              journey in miniature. Illustrative flow only — every
              label is an existing promise, no names/prices/ratings. */}
          <div className="relative overflow-hidden rounded-sheet p-4 shadow-[0_32px_64px_-40px_rgba(7,42,38,0.8)] sm:p-5 lg:col-span-5" style={panelStyle}>
            <span aria-hidden className="pointer-events-none absolute -end-16 -top-16 h-56 w-56 rounded-full border border-sw-lime/25" />
            <span aria-hidden className="pointer-events-none absolute -end-8 -top-8 h-36 w-36 rounded-full border border-sw-lime/20" />
            <span aria-hidden className="sw-ghost pointer-events-none absolute top-3 start-5 select-none whitespace-nowrap text-[3.4rem] font-extrabold leading-none tracking-[-0.03em] text-white/10 sm:text-[4.25rem]" data-ghost="Swasth." />
            <div className="relative mt-14 sm:mt-16">
              <span className={`absolute -top-9 start-0 ${floatCls}`}>
                <Sticker tone="lime" tilt>
                  <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
                </Sticker>
              </span>
              <FrostedCard padding="md" className="rounded-card shadow-[0_24px_48px_-28px_rgba(7,42,38,0.7)]">
                <p className="flex items-center justify-between gap-3">
                  <span className="text-base font-extrabold tracking-[-0.01em] text-sw-forest">{t('pub6.hero.cardTitle')}</span>
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
                    <Pill className="h-5 w-5" />
                  </span>
                </p>
                <p className="mt-3.5 flex min-h-12 items-center gap-2.5 rounded-full border border-sw-hairline bg-white px-4 text-sm font-semibold text-sw-muted">
                  <Search className="h-[18px] w-[18px] shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{t('pub2.hero.searchPh')}</span>
                  <Mic className="h-[18px] w-[18px] shrink-0 text-sw-olive" aria-hidden />
                </p>
                <ol className="mt-2">
                  {[
                    { icon: Truck, label: t('pub6.hero.sentChip') },
                    { icon: Store, label: t('pub6.hero.replyChip') },
                    { icon: ShieldCheck, label: t('pub.trust.rx').replace(/^✓\s*/, '') },
                  ].map((r, i) => (
                    <li key={r.label} className="relative flex items-center gap-3 py-2.5">
                      {i < 2 ? <span aria-hidden className="absolute start-[17px] top-11 h-4 w-px bg-sw-olive/35" /> : null}
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                        <r.icon className="h-[18px] w-[18px]" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-sw-ink">{r.label}</span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="border-t border-sw-hairline pt-3.5 text-sm leading-relaxed text-sw-muted">{t('pub2.hero.trustD')}</p>
              </FrostedCard>
              <span className={`absolute -bottom-4 end-2 hidden min-[430px]:block ${floatCls}`} style={{ animationDelay: '1.4s' }}>
                <Sticker tone="white">
                  <Mic aria-hidden /> {t('pub.trust.voice').replace(/^✓\s*/, '')}
                </Sticker>
              </span>
            </div>
          </div>
        </div>

        {/* Intro statement — editorial band, existing pub2.intro copy */}
        <div className="mt-14 border-y border-sw-hairline py-11 sm:mt-20 sm:py-16">
          <Eyebrow>{t('pub2.intro.eyebrow')}</Eyebrow>
          <p className="sw-home-title mt-5 max-w-4xl text-[1.875rem] font-semibold leading-[1.16] tracking-[-0.015em] text-sw-ink sm:text-[2.75rem] sm:leading-[1.12]">
            {t('pub2.intro.statement')} <span className="text-sw-olive">{t('pub2.intro.accent')}</span>
          </p>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-sw-muted sm:text-lg">{t('pub2.intro.sub')}</p>
        </div>

        {/* How it works — Timeline + partner card */}
        <div id="how" className="mt-12 scroll-mt-24 sm:mt-16">
          <SectionHeader eyebrow={t('pub.hero.how')} title={t('pub2.how.title')} accent={t('pub2.how.accent')} size="lg" />
          <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-[1.6fr_1fr] lg:gap-6">
            <div className="rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
              <Timeline
                steps={steps.map((s, i) => ({
                  label: `${s.n} · ${s.title}`,
                  sub: s.text,
                  state: i === 0 ? 'done' : i === 1 ? 'current' : 'todo',
                }))}
              />
            </div>
            <article className="relative flex flex-col overflow-hidden rounded-sheet bg-sw-forest p-6 text-white sm:p-8">
              <span aria-hidden className="sw-ghost pointer-events-none absolute bottom-3 end-4 select-none whitespace-nowrap text-[clamp(3.5rem,14vw,5rem)] font-extrabold leading-none tracking-[-0.03em] text-white/10" data-ghost="Swasth." />
              <p className="relative text-sm font-extrabold uppercase tracking-[0.18em] text-sw-lime">✦ {t('pub2.partner.eyebrow')}</p>
              <h2 className="relative mt-3 text-2xl font-semibold leading-snug tracking-[-0.01em]">{t('pub2.partner.t')}</h2>
              <p className="relative mt-2 flex-1 text-base leading-relaxed text-sw-cream/80">{t('pub2.partner.d')}</p>
              <Link
                href="/partner-apply"
                prefetch={false}
                className="group pressable relative mt-6 inline-flex min-h-12 items-center gap-2.5 self-start rounded-full bg-sw-lime py-1.5 pe-1.5 ps-5 text-base font-bold text-sw-forest outline-none transition duration-200 ease-out hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-lime/70"
              >
                {t('pub2.partner.cta')}
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-forest text-sw-lime transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
                  <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
                </span>
              </Link>
            </article>
          </div>
        </div>
      </section>

      {/* Voice / search entry — existing wiring, kept exactly */}
      <section className={`${wrap} pt-4 sm:pt-10`}>
        <div className="relative overflow-hidden rounded-sheet border border-sw-hairline bg-sw-mint/60 px-5 py-7 dark:bg-white/5 sm:p-8">
          <span aria-hidden className="pointer-events-none absolute -end-14 -top-14 h-48 w-48 rounded-full border-[14px] border-sw-forest/[0.06]" />
          <span aria-hidden className="pointer-events-none absolute -bottom-20 -start-10 h-52 w-52 rounded-full border border-sw-olive/20" />
          <div className="relative">
            <VoiceToggleHome />
          </div>
        </div>
      </section>

      {/* WHY — varied editorial cards, not uniform columns */}
      <section className={`${wrap} py-16 sm:py-28`}>
        <SectionHeader eyebrow={t('pub2.why.eyebrow')} title={t('pub2.why.title')} accent={t('pub2.why.accent')} size="lg" />
        <div className="mt-9 grid gap-4 md:mt-12 md:grid-cols-3">
          {why.map((c, i) => (
            <article
              key={c.title}
              className={`relative overflow-hidden rounded-sheet p-6 transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] sm:p-7 ${c.tone}`}
            >
              <span aria-hidden data-ghost={String(i + 1).padStart(2, '0')} className={`sw-ghost pointer-events-none absolute -top-3 end-4 select-none text-7xl font-extrabold tabular-nums tracking-[-0.03em] ${c.ghost}`} />
              <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${c.chip}`}>
                <c.icon className="h-7 w-7" aria-hidden />
              </span>
              <h3 className="relative mt-5 text-xl font-bold tracking-[-0.01em]">{c.title}</h3>
              <p className={`relative mt-2 text-base leading-relaxed ${c.sub}`}>{c.text}</p>
            </article>
          ))}
        </div>

        {/* Trust ledger on the editorial panel */}
        <div className="relative mt-6 overflow-hidden rounded-sheet p-4 sm:mt-8 sm:p-8" style={panelStyle}>
          <span aria-hidden className="sw-ghost pointer-events-none absolute bottom-3 end-4 select-none whitespace-nowrap text-[clamp(4rem,12vw,6.5rem)] font-extrabold leading-none tracking-[-0.03em] text-white/10" data-ghost="Swasth." />
          <span aria-hidden className="pointer-events-none absolute -start-12 -top-12 h-44 w-44 rounded-full border border-sw-lime/25" />
          <div className="relative grid items-center gap-6 lg:grid-cols-2">
            <div className="px-2 pt-2 sm:px-0">
              <Eyebrow tone="lime">{t('pub6.check.eyebrow')}</Eyebrow>
              <p className="sw-home-title mt-3 max-w-md text-3xl font-semibold leading-[1.12] tracking-[-0.015em] text-white sm:text-4xl">{t('pub2.check.t')}</p>
              <p className="mt-3 max-w-md text-base leading-relaxed text-sw-cream/80">{t('pub.safety')}</p>
            </div>
            <FrostedCard padding="lg" className="w-full rounded-card">
              <ul>
                {checks.map((x, i) => (
                  <li key={x} className={`flex items-start gap-3 py-3.5 text-base font-medium leading-relaxed text-sw-ink ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime" aria-hidden>
                      <Check className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">{x}</span>
                    <span aria-hidden className="shrink-0 text-sm font-extrabold tabular-nums text-sw-olive">{String(i + 1).padStart(2, '0')}</span>
                  </li>
                ))}
              </ul>
            </FrostedCard>
          </div>
        </div>
      </section>

      {/* SERVICES — rich varied cards, first one wide */}
      <section className={`${wrap} pb-14 sm:pb-24`}>
        <SectionHeader eyebrow={t('pub2.svc.eyebrow')} title={t('pub2.svc.title')} accent={t('pub2.svc.accent')} size="lg" />
        <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-3">
          {services.map((s) => (
            <Link
              key={s.title}
              href={s.href}
              prefetch={false}
              className={`group pressable relative flex flex-col overflow-hidden rounded-sheet p-6 outline-none transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-7 ${s.tone} ${s.wide ? 'lg:col-span-2' : ''}`}
            >
              <span aria-hidden className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full border-[12px] border-current opacity-[0.07]" />
              <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${s.chip}`}>
                <s.icon className="h-7 w-7" aria-hidden />
              </span>
              <span className="relative mt-5 block text-2xl font-bold tracking-[-0.01em]">{s.title}</span>
              <span className={`relative mt-2 block max-w-xl flex-1 text-base leading-relaxed ${s.sub}`}>{s.text}</span>
              <span className="relative mt-6 inline-flex items-center gap-2 text-base font-bold">
                {s.linkLabel}
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
                  <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
                </span>
              </span>
            </Link>
          ))}
        </div>
        <p className="mt-8 flex max-w-3xl items-start gap-3 rounded-card border border-sw-hairline bg-sw-card px-5 py-4 text-base leading-relaxed text-sw-forest">
          <CalendarCheck className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
          {t('pub.safety')}
        </p>
      </section>

      {/* STORIES — honest placeholder, editorial treatment */}
      <section className="relative overflow-hidden bg-sw-forest text-white">
        <span aria-hidden className="pointer-events-none absolute top-2 end-6 select-none text-[8rem] font-extrabold leading-none text-white/[0.06] sm:text-[10rem]">”</span>
        <span aria-hidden className="pointer-events-none absolute -bottom-20 -start-10 h-64 w-64 rounded-full border border-sw-lime/20" />
        <div className={`${wrap} relative py-14 sm:py-24`}>
          <SectionHeader tone="dark" size="lg" eyebrow={t('pub2.testi.eyebrow')} title={t('pub2.testi.title')} accent={t('pub2.testi.accent')} />
          <div className="mt-9 grid gap-8 md:mt-12 md:grid-cols-2 md:gap-0">
            {[t('pub2.testi.placeholder'), t('pub2.testi.placeholder2')].map((x, i) => (
              <p
                key={x}
                className={`max-w-xl text-xl font-medium leading-relaxed text-sw-cream/90 ${i === 1 ? 'border-t border-white/15 pt-10 md:border-s md:border-t-0 md:ps-12 md:pt-0' : 'md:pe-12'}`}
              >
                {x}
              </p>
            ))}
          </div>
          <ul className="mt-10 flex flex-wrap gap-2">
            {trustPills.map((x) => (
              <li key={x} className="inline-flex min-h-12 items-center gap-1.5 rounded-full border border-white/25 px-4 text-sm font-bold leading-snug text-sw-cream">
                <Check className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden /> {x}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* PARTNERS — RichRow ledger card */}
      <section className={`${wrap} py-14 sm:py-24`}>
        <SectionHeader eyebrow={t('pub.foot.partners')} title={t('reg.home.t')} copy={t('reg.home.d')} size="lg" />
        <div className="mt-8 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card sm:mt-10">
          {partners.map((c, i) => (
            <Link
              key={c.href}
              href={c.href}
              prefetch={false}
              className={`block outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}
            >
              <RichRow icon={<c.icon className="h-6 w-6" aria-hidden />} title={c.label} sub={c.sub} meta={t('reg.submit')} metaClassName="hidden min-[560px]:block" chevron />
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ — mirrors the JSON-LD in page.tsx */}
      <section className="mx-auto w-full max-w-3xl px-5 pb-14 sm:px-6 sm:pb-24">
        <SectionHeader title={t('pub.faq.title')} size="lg" />
        <div className="mt-8">
          <FaqList items={faqs} />
        </div>
        <p className="mt-6 text-center text-base text-sw-muted">
          {t('pub.faq.more')}{' '}
          <Link href="/help" className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.faq.help')}
          </Link>
        </p>
      </section>

      {/* FINAL CTA — full-bleed editorial forest panel */}
      <section className="relative overflow-hidden" style={panelStyle}>
        <span aria-hidden className="sw-ghost pointer-events-none absolute top-4 end-4 select-none whitespace-nowrap text-[clamp(4.5rem,16vw,10rem)] font-extrabold leading-none tracking-[-0.03em] text-white/10" data-ghost="Swasth." />
        <span aria-hidden className="pointer-events-none absolute -bottom-24 -start-16 h-72 w-72 rounded-full border border-sw-lime/25" />
        <span aria-hidden className="pointer-events-none absolute -bottom-16 -start-8 h-48 w-48 rounded-full border border-sw-lime/20" />
        <div className={`${wrap} relative py-14 sm:py-24`}>
          <span className={floatCls}>
            <Sticker tone="lime" tilt>
              <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
            </Sticker>
          </span>
          <h2 className="sw-home-title mt-6 max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-[-0.015em] text-white sm:text-5xl sm:leading-[1.1]">
            {t('pub2.final.title')} <span className="text-sw-lime">{t('pub2.final.accent')}</span>
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-sw-cream/85 sm:text-lg">{t('pub6.final.sub')}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <ArrowButton href="/login" variant="lime">{t('pub.nav.openApp')}</ArrowButton>
            <Link
              href="/medicines"
              className="pressable inline-flex min-h-14 items-center gap-2.5 rounded-full border border-white/35 px-6 text-base font-bold text-white outline-none transition duration-200 ease-out hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
            >
              <Search className="h-5 w-5" aria-hidden /> {t('pub.hero.search')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
