// Homepage — showcase §1 structure bilkul: cream field, eyebrow,
// bold headline with olive accent phrase, pill search with lime
// arrow chip, mint trust pills, editorial forest panel, then steps +
// forest partner card. v6 richness pass: the hero panel is now a
// living product vignette (request → reply → pharmacist check, all
// copy from existing keys, no invented names/prices/ratings),
// floating trust chips with subtle motion, intro statement band,
// steps as a Timeline, varied service cards, trust ledger, partner
// RichRows, editorial stories + final CTA. Phone: emerald hero panel + bottom nav (owner 2026-12-29).
import Link from 'next/link'
import {
  ArrowUpRight, FlaskConical, HeartPulse, Mic,
  PhoneCall, Pill, Search, ShieldCheck, Stethoscope, Store, Truck,
} from 'lucide-react'
import type { TFunc } from './server-t'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { RichRow } from '@/components/design/rich-row'
import { SectionHeader } from '@/components/design/section-header'
import { Timeline } from '@/components/design/timeline'
import { FaqList } from './_components'

const wrap = 'mx-auto w-full max-w-[80rem] px-4 sm:px-6 lg:px-8'
// Editorial panel standing in for photography: deep forest, fine dot
// grid, oversized ghost wordmark. Real photography replaces it later.
const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage: 'linear-gradient(160deg, #0d443c 0%, var(--sw-forest) 55%, var(--sw-forest-deep) 100%)',
}

export function HomeSectionsView({ t }: { t: TFunc }) {
  const steps = [
    { n: '01', title: t('pub.step1.t').replace(/^\d+\.\s*/, ''), text: t('pub.step1.d') },
    { n: '02', title: t('pub.step2.t').replace(/^\d+\.\s*/, ''), text: t('pub.step2.d') },
    { n: '03', title: t('pub2.step3.t'), text: t('pub2.step3.d') },
  ]
  const why = [
    { icon: ShieldCheck, title: t('pub2.why1.t'), text: t('pub2.why1.d'), tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest' },
    { icon: Search, title: t('pub2.why2.t'), text: t('pub2.why2.d'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
    { icon: Mic, title: t('pub2.why3.t'), text: t('pub2.why3.d'), tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-card text-sw-forest' },
  ]
  const services = [
    { icon: Pill, title: t('pub2.svc.med.t'), text: t('pub2.svc.med.d'), href: '/medicines', linkLabel: t('pub.hero.search'), tone: 'bg-sw-forest text-white', sub: 'text-sw-cream/80', chip: 'bg-sw-lime text-sw-forest', wide: true },
    { icon: Stethoscope, title: t('pub2.svc.doc.t'), text: t('pub2.svc.doc.d'), href: '/doctors', linkLabel: t('pub.svc3.l'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', wide: false },
    { icon: FlaskConical, title: t('pub2.svc.lab.t'), text: t('pub.svc4.d'), href: '/labs', linkLabel: t('pub.svc4.l'), tone: 'bg-sw-mint text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-card text-sw-forest', wide: false },
    { icon: HeartPulse, title: t('pub2.svc.plan.t'), text: t('pub2.svc.plan.d'), href: '/app', linkLabel: t('pub2.svc.plan.l'), tone: 'border border-sw-hairline bg-sw-card text-sw-ink', sub: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest', wide: true },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))
  const categories = [
    { icon: Pill, label: t('pub2.nav.medicines'), sub: t('pub6.cat.med.d'), href: '/medicines', tone: 'bg-sw-forest text-white', subTone: 'text-sw-cream/75', chip: 'bg-sw-lime text-sw-forest' },
    { icon: Stethoscope, label: t('pub2.nav.doctors'), sub: t('pub6.cat.doc.d'), href: '/doctors', tone: 'bg-sw-mint text-sw-forest', subTone: 'text-sw-muted', chip: 'bg-sw-card text-sw-forest' },
    { icon: FlaskConical, label: t('pub2.nav.lab'), sub: t('pub6.cat.lab.d'), href: '/labs', tone: 'bg-sw-card text-sw-forest', subTone: 'text-sw-muted', chip: 'bg-sw-mint text-sw-forest' },
    { icon: Store, label: t('pub.nav.pharmacy'), sub: t('pub6.cat.pharm.d'), href: '/pharmacies', tone: 'bg-sw-sage text-sw-forest', subTone: 'text-sw-muted', chip: 'bg-sw-forest text-sw-lime' },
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
      <section className={`${wrap} pb-8 pt-4 sm:pb-14 sm:pt-16 lg:pb-20 lg:pt-24`}>
        <div className="grid items-center gap-9 lg:grid-cols-12 lg:gap-14">
          <div className="min-w-0 max-sm:rounded-[1.75rem] max-sm:bg-[linear-gradient(165deg,#0d443c_0%,var(--sw-forest)_58%,var(--sw-forest-deep)_100%)] max-sm:p-5 max-sm:shadow-[0_32px_56px_-36px_rgba(7,42,38,0.85)] lg:col-span-7">
            <Eyebrow className="max-sm:text-sw-lime">{t('pub2.hero.eyebrow')}</Eyebrow>
            <h1 className="sw-home-title mt-4 max-w-[12ch] text-[2.375rem] font-bold leading-[1.06] tracking-[-0.02em] text-sw-ink max-sm:text-white sm:mt-6 sm:max-w-[13ch] sm:text-6xl sm:font-semibold sm:leading-[1.05] lg:text-7xl">
              {t('pub2.hero.title')} <span className="text-sw-olive max-sm:text-sw-lime">{t('pub2.hero.accent')}</span>
            </h1>
            <p className="mt-4 max-w-xl text-base leading-[1.6] text-sw-muted max-sm:text-sw-cream/85 sm:mt-7 sm:text-xl sm:leading-[1.6]">
              <span className="sm:hidden">{t('pub2.hero.mobileSub')}</span>
              <span className="hidden sm:inline">{t('pub.hero.sub')}</span>
            </p>
            <form
              action="/medicines/all"
              method="get"
              role="search"
              className="group mt-5 flex min-h-16 max-w-lg items-center gap-3 rounded-full border border-input bg-sw-card py-2 pe-2 ps-5 shadow-[0_24px_48px_-28px_rgba(11,59,54,0.55),0_2px_8px_rgba(11,59,54,0.06)] transition duration-200 ease-out focus-within:border-sw-olive focus-within:ring-[3px] focus-within:ring-sw-olive/40 max-sm:border-0 max-sm:shadow-[0_20px_36px_-20px_rgba(0,0,0,0.55)] sm:mt-8 sm:min-h-14 sm:rounded-[0.75rem] sm:py-1.5 sm:pe-1.5 sm:ps-6"
            >
              <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
              <label className="sr-only" htmlFor="home-medicine-search">{t('pub.hero.search')}</label>
              <input
                id="home-medicine-search"
                name="q"
                type="search"
                placeholder={t('pub2.hero.searchPh')}
                className="h-11 min-w-0 flex-1 bg-transparent text-base font-semibold text-sw-ink outline-none placeholder:font-medium placeholder:text-sw-muted"
              />
              <button
                type="submit"
                aria-label={t('common.search')}
                className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest outline-none transition-transform duration-200 ease-out hover:translate-x-0.5 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 max-sm:bg-sw-forest max-sm:text-white sm:h-11 sm:w-11 rtl:hover:-translate-x-0.5"
              >
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </button>
            </form>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-sw-muted max-sm:text-sw-cream/75">{t('pub2.hero.searchNote')}</p>
            {/* Phone trust row: three proof points under the one
                search action, no extra buttons competing with it. */}
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold text-sw-cream sm:hidden">
              <li className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden />{t('pub2.why1.t')}</li>
              <li className="inline-flex items-center gap-1.5"><Search className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden />{t('pub2.why2.t')}</li>
              <li className="inline-flex items-center gap-1.5"><Mic className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden />{t('pub2.why3.t')}</li>
            </ul>
            {/* Phone-only task grid: all four entry points visible —
                the old rail cut cards mid-text (re-audit). */}
            <nav aria-label={t('pub2.hero.categories')} className="mt-5 grid grid-cols-2 gap-2.5 sm:hidden">
              {categories.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  prefetch={false}
                  className={`pressable relative flex min-h-32 flex-col justify-between overflow-hidden rounded-[1.25rem] border border-sw-hairline p-4 outline-none transition duration-200 ease-out active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${c.tone}`}
                >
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
            <Link
              href="/app"
              prefetch={false}
              className="pressable mt-2.5 flex min-h-14 items-center gap-3 rounded-[1.25rem] border border-sw-hairline bg-sw-card px-4 py-3 outline-none transition duration-200 ease-out active:scale-[0.99] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:hidden"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <HeartPulse className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-snug text-sw-ink">{t('pub2.svc.plan.t')}</span>
                <span className="block text-sm leading-snug text-sw-muted">{t('pub2.svc.plan.d')}</span>
              </span>
              <ArrowUpRight className="h-5 w-5 shrink-0 text-sw-olive rtl:-scale-x-100" aria-hidden />
            </Link>
          </div>

          {/* Editorial panel with REAL destination links. Desktop
              only (fix round 5): phones already show the same four
              destinations as the task grid above — repeating them as
              a list right below was the care-categories duplicate. */}
          <div className="relative hidden overflow-hidden rounded-sheet p-4 shadow-[0_32px_64px_-40px_rgba(7,42,38,0.8)] sm:block sm:p-5 lg:col-span-5" style={panelStyle}>
            <div className="relative">
              <div className="rounded-card bg-sw-card p-5 shadow-[0_24px_48px_-28px_rgba(7,42,38,0.7)]">
                <p className="flex items-center justify-between gap-3">
                  <span className="text-base font-bold tracking-[-0.01em] text-sw-forest">{t('pub2.hero.categories')}</span>
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
                    <Pill className="h-5 w-5" />
                  </span>
                </p>
                <nav aria-label={t('pub2.hero.categories')} className="mt-2 divide-y divide-sw-hairline">
                  {categories.map((c) => (
                    <Link
                      key={c.href}
                      href={c.href}
                      prefetch={false}
                      className="group pressable flex min-h-14 items-center gap-3 rounded-xl px-1 py-2.5 outline-none transition hover:bg-sw-sage/70 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                        <c.icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-bold leading-snug text-sw-ink">{c.label}</span>
                        <span className="block text-sm leading-snug text-sw-muted">{c.sub}</span>
                      </span>
                      <ArrowUpRight className="h-5 w-5 shrink-0 text-sw-olive transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" aria-hidden />
                    </Link>
                  ))}
                </nav>
              </div>
            </div>
          </div>
        </div>

        {/* Emergency prominence (report §4: 112 was weak/below fold):
            one tap-to-call strip right under the hero, before any
            marketing section. */}
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[1.25rem] border border-sw-olive/40 bg-sw-mint/70 px-4 py-4 dark:bg-white/5 sm:mt-14 sm:px-6">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
            <PhoneCall className="h-6 w-6" aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-base leading-relaxed text-sw-ink">
            <strong className="font-bold">{t('pub.help.em.t')}</strong>{' '}
            {t('pub.help.em.d', { number: '112' })}
          </p>
          <a href="tel:112" className="pressable inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
            <PhoneCall className="h-5 w-5" aria-hidden /> 112
          </a>
        </div>

        {/* How it works — Timeline + partner card */}
        <div id="how" className="mt-10 scroll-mt-24 sm:mt-16">
          <SectionHeader eyebrow={t('pub.hero.how')} title={`${t('pub2.how.title')} ${t('pub2.how.accent')}`} size="lg" />
          <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-[1.6fr_1fr] lg:gap-6">
            <div className="rounded-[1.5rem] border border-sw-hairline bg-sw-card p-5 sm:rounded-sheet sm:p-8">
              <Timeline
                steps={steps.map((s) => ({
                  label: s.title,
                  sub: s.text,
                  // Uniform numbered steps: mixed done/current/todo
                  // states implied a progress the visitor is not on.
                  state: 'todo' as const,
                }))}
              />
            </div>
            <article className="relative flex flex-col overflow-hidden rounded-[1.5rem] bg-sw-forest p-5 text-white sm:rounded-card sm:p-8">
              <p className="relative text-sm font-bold text-sw-lime">{t('pub2.partner.eyebrow')}</p>
              <h2 className="relative mt-3 text-2xl font-semibold leading-snug tracking-[-0.01em]">{t('pub2.partner.t')}</h2>
              <p className="relative mt-2 text-base leading-relaxed text-sw-cream/80">{t('pub2.partner.d')}</p>
              <ul className="relative mt-5 flex flex-1 flex-wrap content-start gap-2">
                {partners.map((c) => (
                  <li key={c.href}>
                    <Link
                      href={c.href}
                      prefetch={false}
                      className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/30 px-3.5 text-sm font-bold text-sw-cream outline-none transition duration-200 ease-out hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-lime/70"
                    >
                      <c.icon className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden /> {c.label}
                    </Link>
                  </li>
                ))}
              </ul>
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
      <section className={`${wrap} pt-2 sm:pt-10`}>
        <div className="relative overflow-hidden rounded-[1.5rem] border border-sw-hairline bg-sw-mint/60 px-5 py-6 dark:bg-white/5 sm:rounded-card sm:p-8">
          <div className="relative">
            <VoiceToggleHome />
          </div>
        </div>
      </section>

      {/* WHY — varied editorial cards, not uniform columns */}
      <section className={`${wrap} py-10 sm:py-20`}>
        <SectionHeader eyebrow={t('pub2.why.eyebrow')} title={`${t('pub2.why.title')} ${t('pub2.why.accent')}`} size="lg" />
        <div className="mt-7 grid gap-3 md:mt-12 md:grid-cols-3">
          {why.map((c) => (
            <article
              key={c.title}
              className={`relative overflow-hidden rounded-[1.5rem] p-5 sm:rounded-sheet sm:p-7 ${c.tone}`}
            >
              <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${c.chip}`}>
                <c.icon className="h-7 w-7" aria-hidden />
              </span>
              <h3 className="relative mt-5 text-xl font-bold tracking-[-0.01em]">{c.title}</h3>
              <p className={`relative mt-2 text-base leading-relaxed ${c.sub}`}>{c.text}</p>
            </article>
          ))}
        </div>

      </section>

      {/* SERVICES — rich varied cards, first one wide. Phones merged
          these into the hero task grid + care-plan row above, so the
          same four destinations are not repeated (re-audit 5). */}
      <section className={`${wrap} hidden pb-12 sm:block sm:pb-16`}>
        <SectionHeader eyebrow={t('pub2.svc.eyebrow')} title={`${t('pub2.svc.title')} ${t('pub2.svc.accent')}`} size="lg" />
        <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-3">
          {services.map((s) => (
            <Link
              key={s.title}
              href={s.href}
              prefetch={false}
              className={`group pressable relative flex flex-col overflow-hidden rounded-sheet p-6 outline-none transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_28px_48px_-32px_rgba(11,59,54,0.55)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-7 ${s.tone} ${s.wide ? 'lg:col-span-2' : ''}`}
            >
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
      </section>

      {/* PARTNERS — RichRow ledger card */}
      <section className={`${wrap} py-10 sm:py-16`}>
        <SectionHeader eyebrow={t('pub.foot.partners')} title={t('reg.home.t')} copy={t('reg.home.d')} size="lg" />
        <div className="mt-7 overflow-hidden rounded-[1.5rem] border border-sw-hairline bg-sw-card sm:mt-10 sm:rounded-sheet">
          {partners.map((c, i) => (
            <Link
              key={c.href}
              href={c.href}
              prefetch={false}
              className={`block outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}
            >
              <RichRow icon={<c.icon className="h-6 w-6" aria-hidden />} title={c.label} sub={c.sub} meta={t('reg.submit')} metaClassName="hidden min-[560px]:block" chevron className="rounded-none border-0 bg-transparent px-5 py-4 sm:px-6" />
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ — mirrors the JSON-LD in page.tsx */}
      <section className={`${wrap} pb-10 sm:pb-16`}>
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-4">
            <SectionHeader title={t('pub.faq.title')} size="lg" />
          </div>
          <div className="lg:col-span-8">
            <FaqList items={faqs} />
          </div>
        </div>
        <p className="mt-6 text-center text-base text-sw-muted lg:text-start">
          {t('pub.faq.more')}{' '}
          <Link href="/help" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.faq.help')}
          </Link>
        </p>
      </section>

      {/* FINAL CTA — inset editorial panel; the cream gap below it
          separates it from the footer instead of merging into one
          green mass (re-audit round 3). */}
      <section className={`${wrap} pb-10 sm:pb-16`}>
        <div className="relative overflow-hidden rounded-[1.75rem] px-5 py-10 sm:rounded-sheet sm:px-10 sm:py-16" style={panelStyle}>
          <h2 className="sw-home-title max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-[-0.015em] text-white sm:text-5xl sm:leading-[1.1]">
            {t('pub2.final.title')} {t('pub2.final.accent')}
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-sw-cream/85 sm:text-lg">{t('pub6.final.sub')}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <ArrowButton href="/login" variant="lime">{t('pub.nav.openApp')}</ArrowButton>
            <Link
              href="/medicines"
              prefetch={false}
              className="pressable inline-flex min-h-14 items-center gap-2.5 rounded-[0.75rem] border border-white/35 px-6 text-base font-bold text-white outline-none transition duration-200 ease-out hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
            >
              <Search className="h-5 w-5" aria-hidden /> {t('pub.hero.search')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
