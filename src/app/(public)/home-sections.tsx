'use client'
// Homepage — showcase §1 structure bilkul: cream field, eyebrow,
// bold headline with olive accent phrase, pill search with lime
// arrow chip, mint trust pills, editorial forest panel with frosted
// trust card, then 01/02/03 steps + forest partner card. Below the
// fold: editorial flow (hairline rows, varied rhythm — no uniform
// card grids, no generic gradient blobs). No invented prices,
// ratings or testimonials anywhere.
import Link from 'next/link'
import {
  ArrowUpRight, CalendarCheck, Check, FlaskConical, HeartPulse, Pill,
  Search, ShieldCheck, Stethoscope, Store, Truck,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'
import { SectionHeader } from '@/components/design/section-header'
import { Sticker } from '@/components/design/sticker'
import { FaqList } from './_components'

const wrap = 'mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8'
// Editorial panel standing in for photography: deep forest, fine dot
// grid, oversized ghost wordmark. Real photography replaces it later.
const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage:
    'radial-gradient(rgba(198,232,138,0.16) 1px, transparent 1px), linear-gradient(160deg, var(--sw-forest) 0%, var(--sw-forest-deep) 100%)',
  backgroundSize: '22px 22px, 100% 100%',
}

export function HomeSections() {
  const t = useT()
  const steps = [
    { n: '01', title: t('pub.step1.t').replace(/^\d+\.\s*/, ''), text: t('pub.step1.d') },
    { n: '02', title: t('pub.step2.t').replace(/^\d+\.\s*/, ''), text: t('pub.step2.d') },
    { n: '03', title: t('pub2.step3.t'), text: t('pub2.step3.d') },
  ]
  const why = [
    { n: '01', title: t('pub2.why1.t'), text: t('pub2.why1.d') },
    { n: '02', title: t('pub2.why2.t'), text: t('pub2.why2.d') },
    { n: '03', title: t('pub2.why3.t'), text: t('pub2.why3.d') },
  ]
  const checks = [t('pub2.check1'), t('pub2.check2'), t('pub2.check3'), t('pub2.check4')]
  const services = [
    { icon: Pill, title: t('pub2.svc.med.t'), text: t('pub2.svc.med.d'), href: '/medicines', linkLabel: t('pub.hero.search') },
    { icon: Stethoscope, title: t('pub2.svc.doc.t'), text: t('pub2.svc.doc.d'), href: '/doctors', linkLabel: t('pub.svc3.l') },
    { icon: FlaskConical, title: t('pub2.svc.lab.t'), text: t('pub.svc4.d'), href: '/doctors', linkLabel: t('pub.svc4.l') },
    { icon: HeartPulse, title: t('pub2.svc.plan.t'), text: t('pub2.svc.plan.d'), href: '/app', linkLabel: t('pub2.svc.plan.l') },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))
  const trustPills = [t('pub.hero.badge'), t('pub.trust.rx').replace(/^✓\s*/, ''), t('pub.trust.voice').replace(/^✓\s*/, '')]

  return (
    <div className="bg-sw-cream text-sw-ink">
      {/* HERO — showcase §1: cream, asymmetric 7/5, pill search */}
      <section className={`${wrap} pb-10 pt-10 sm:pt-14 lg:pb-14 lg:pt-20`}>
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="min-w-0 lg:col-span-7">
            <Eyebrow>{t('pub2.hero.eyebrow')}</Eyebrow>
            <h1 className="mt-5 max-w-[13ch] text-[2.5rem] font-bold leading-[1.08] tracking-[-0.02em] text-sw-ink sm:text-6xl lg:text-[4.25rem]">
              {t('pub2.hero.title')} <span className="text-sw-olive">{t('pub2.hero.accent')}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-sw-muted">{t('pub.hero.sub')}</p>
            <Link
              href="/medicines"
              className="group mt-8 flex min-h-14 max-w-lg items-center gap-3 rounded-full border border-sw-hairline bg-sw-card py-1.5 pe-1.5 ps-6 text-base font-semibold text-sw-muted shadow-[0_1px_2px_rgba(11,61,42,0.05)] outline-none transition duration-200 ease-out hover:border-sw-olive/50 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              <Search className="h-5 w-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t('pub2.hero.searchPh')}</span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
              </span>
            </Link>
            <ul className="mt-6 flex flex-wrap gap-2" aria-label={t('pub.hero.badge')}>
              {trustPills.map((x) => (
                <li key={x} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-sw-mint px-3.5 text-sm font-bold text-sw-forest">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </div>

          {/* Editorial panel + frosted trust card (photo pending) */}
          <div className="relative min-h-80 overflow-hidden rounded-[1.75rem] lg:col-span-5 lg:min-h-[26rem]" style={panelStyle}>
            <span aria-hidden className="pointer-events-none absolute top-3 start-5 select-none text-[5.5rem] font-extrabold leading-none tracking-[-0.03em] text-white/10">
              Swasth.
            </span>
            <span className="absolute start-5 top-24 sm:top-28">
              <Sticker tone="lime">
                <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
              </Sticker>
            </span>
            <FrostedCard padding="lg" className="absolute inset-x-4 bottom-4 rounded-[1.25rem] sm:inset-x-5 sm:bottom-5">
              <p className="text-lg font-bold leading-snug text-sw-forest">{t('pub.trust.licence').replace(/^✓\s*/, '')}</p>
              <p className="mt-1.5 text-base leading-relaxed text-sw-muted">{t('pub2.hero.trustD')}</p>
            </FrostedCard>
          </div>
        </div>

        {/* Steps + partner — showcase 4-card row, hairline white cards */}
        <div id="how" className="mt-12 grid scroll-mt-24 gap-3 sm:grid-cols-2 lg:mt-16 lg:grid-cols-4">
          {steps.map((s) => (
            <article key={s.n} className="rounded-[1.25rem] border border-sw-hairline bg-sw-card p-6">
              <p className="text-xs font-extrabold tracking-[0.18em] text-sw-olive">✦ {s.n}</p>
              <h2 className="mt-3 text-lg font-bold leading-snug tracking-[-0.01em] text-sw-forest">{s.title}</h2>
              <p className="mt-2 text-base leading-relaxed text-sw-muted">{s.text}</p>
            </article>
          ))}
          <article className="flex flex-col rounded-[1.25rem] bg-sw-forest p-6 text-white">
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-sw-lime">✦ {t('pub2.partner.eyebrow')}</p>
            <h2 className="mt-3 text-lg font-bold leading-snug tracking-[-0.01em]">{t('pub2.partner.t')}</h2>
            <p className="mt-2 flex-1 text-base leading-relaxed text-sw-cream/80">{t('pub2.partner.d')}</p>
            <Link
              href="/register?role=PHARMACY"
              className="pressable mt-5 inline-flex min-h-12 items-center gap-2.5 self-start rounded-full bg-sw-lime py-1.5 pe-1.5 ps-5 text-base font-bold text-sw-forest outline-none transition duration-200 ease-out hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-lime/70"
            >
              {t('pub2.partner.cta')}
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-forest text-sw-lime" aria-hidden>
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
              </span>
            </Link>
          </article>
        </div>
      </section>

      {/* Voice / search entry — existing wiring, kept exactly */}
      <section className={`${wrap} pt-6 sm:pt-10`}>
        <div className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-5 sm:p-8">
          <VoiceToggleHome />
        </div>
      </section>

      {/* WHY — editorial numbered columns, hairline dividers, no boxes */}
      <section className={`${wrap} py-16 sm:py-24`}>
        <SectionHeader eyebrow={t('pub2.why.eyebrow')} title={t('pub2.why.title')} accent={t('pub2.why.accent')} size="lg" />
        <div className="mt-12 grid md:grid-cols-3">
          {why.map((c, i) => (
            <article
              key={c.n}
              className={`border-t border-sw-hairline py-8 md:py-2 ${i > 0 ? 'md:border-s md:ps-8' : ''} ${i < 2 ? 'md:pe-8' : ''}`}
            >
              <p className="text-5xl font-extrabold tabular-nums tracking-[-0.03em] text-sw-forest/15">{c.n}</p>
              <h3 className="mt-4 text-xl font-bold tracking-[-0.01em] text-sw-forest">{c.title}</h3>
              <p className="mt-2 max-w-sm text-base leading-relaxed text-sw-muted">{c.text}</p>
            </article>
          ))}
        </div>
        <div className="relative mt-14 overflow-hidden rounded-[1.75rem] p-5 sm:p-8" style={panelStyle}>
          <span aria-hidden className="pointer-events-none absolute -bottom-8 end-4 select-none text-[7rem] font-extrabold leading-none tracking-[-0.03em] text-white/10">
            Swasth.
          </span>
          <FrostedCard padding="lg" className="relative w-full max-w-md rounded-[1.25rem]">
            <p className="text-xl font-bold tracking-[-0.01em] text-sw-forest">{t('pub2.check.t')}</p>
            <ul className="mt-2">
              {checks.map((x) => (
                <li key={x} className="flex items-start gap-2.5 border-t border-sw-hairline py-3 text-base leading-relaxed text-sw-ink">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </FrostedCard>
        </div>
      </section>

      {/* SERVICES — editorial hairline rows, one tap each */}
      <section className={`${wrap} pb-16 sm:pb-24`}>
        <SectionHeader eyebrow={t('pub2.svc.eyebrow')} title={t('pub2.svc.title')} accent={t('pub2.svc.accent')} size="lg" />
        <div className="mt-10 border-t border-sw-hairline">
          {services.map((s) => (
            <Link
              key={s.title}
              href={s.href}
              prefetch={false}
              className="group grid min-h-24 grid-cols-[auto_1fr_auto] items-center gap-4 border-b border-sw-hairline py-6 outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/60 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 sm:gap-6 sm:px-4"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <s.icon className="h-7 w-7" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-xl font-bold tracking-[-0.01em] text-sw-forest sm:text-2xl">{s.title}</span>
                <span className="mt-1 block max-w-2xl text-base leading-relaxed text-sw-muted">{s.text}</span>
                <span className="mt-1 block text-sm font-bold text-sw-olive">{s.linkLabel}</span>
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
              </span>
            </Link>
          ))}
        </div>
        <p className="mt-8 flex max-w-3xl items-start gap-3 text-base leading-relaxed text-sw-forest">
          <CalendarCheck className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
          {t('pub.safety')}
        </p>
      </section>

      {/* STORIES — honest placeholder, plain divided columns */}
      <section className="bg-sw-forest text-white">
        <div className={`${wrap} py-16 sm:py-24`}>
          <SectionHeader tone="dark" size="lg" eyebrow={t('pub2.testi.eyebrow')} title={t('pub2.testi.title')} accent={t('pub2.testi.accent')} />
          <div className="mt-12 grid gap-10 md:grid-cols-2 md:gap-0">
            {[t('pub2.testi.placeholder'), t('pub2.testi.placeholder2')].map((x, i) => (
              <p
                key={x}
                className={`max-w-xl text-xl font-medium leading-relaxed text-sw-cream/90 ${i === 1 ? 'border-t border-white/15 pt-10 md:border-s md:border-t-0 md:ps-12 md:pt-0' : 'md:pe-12'}`}
              >
                {x}
              </p>
            ))}
          </div>
        </div>
      </section>

      {/* PARTNERS — hairline rows, two columns on laptop */}
      <section className={`${wrap} py-16 sm:py-24`}>
        <SectionHeader eyebrow={t('pub.foot.partners')} title={t('reg.home.t')} copy={t('reg.home.d')} size="lg" />
        <div className="mt-10 grid border-t border-sw-hairline sm:grid-cols-2">
          {[
            { icon: Store, label: t('reg.role.pharmacy'), href: '/register?role=PHARMACY' },
            { icon: Stethoscope, label: t('reg.role.doctor'), href: '/register?role=DOCTOR' },
            { icon: FlaskConical, label: t('reg.role.lab'), href: '/register?role=LAB' },
            { icon: Truck, label: t('reg.role.delivery'), href: '/register?role=DELIVERY' },
          ].map((c, i) => (
            <Link
              key={c.href}
              href={c.href}
              prefetch={false}
              className={`group flex min-h-24 items-center gap-4 border-b border-sw-hairline py-6 outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/60 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 sm:px-4 ${i % 2 === 1 ? 'sm:border-s' : ''}`}
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <c.icon className="h-7 w-7" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xl font-bold tracking-[-0.01em] text-sw-forest">{c.label}</span>
                <span className="mt-0.5 block text-sm font-bold text-sw-olive">{t('reg.submit')}</span>
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
                <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ — mirrors the JSON-LD in page.tsx */}
      <section className="mx-auto w-full max-w-3xl px-4 pb-16 sm:px-6 sm:pb-24">
        <SectionHeader title={t('pub.faq.title')} size="lg" />
        <div className="mt-8">
          <FaqList items={faqs} />
        </div>
        <p className="mt-6 text-center text-base text-sw-muted">
          {t('pub.faq.more')}{' '}
          <Link href="/help" className="inline-flex min-h-12 items-center font-bold text-sw-olive outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.faq.help')}
          </Link>
        </p>
      </section>

      {/* FINAL CTA — full-bleed editorial forest panel */}
      <section className="relative overflow-hidden" style={panelStyle}>
        <span aria-hidden className="pointer-events-none absolute -top-6 end-2 select-none text-[8rem] font-extrabold leading-none tracking-[-0.03em] text-white/10 sm:text-[11rem]">
          Swasth.
        </span>
        <div className={`${wrap} relative py-16 sm:py-24`}>
          <h2 className="max-w-xl text-4xl font-bold leading-[1.1] tracking-[-0.02em] text-white sm:text-5xl">
            {t('pub2.final.title')} <span className="text-sw-lime">{t('pub2.final.accent')}</span>
          </h2>
          <div className="mt-8">
            <ArrowButton href="/login" variant="lime">{t('pub.nav.openApp')}</ArrowButton>
          </div>
        </div>
      </section>
    </div>
  )
}
