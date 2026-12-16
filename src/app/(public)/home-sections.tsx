'use client'
// Clevaro homepage (owner-chosen reference): transparent nav over a
// full-bleed hero, headline bottom-left with lime accent phrase, lime
// arrow-chip CTA, frosted trust card -> intro statement -> why-us pale
// cards + checklist -> staggered 01/02/03 on mint -> 4 tall service
// cards -> honest testimonial placeholder (no invented quotes/stats)
// -> partners -> FAQ -> final CTA. Gradient panels stand in for photos
// (marked below); no prices/ratings are claimed anywhere.
import Link from 'next/link'
import {
  ArrowUpRight, CalendarCheck, Check, FlaskConical, HeartPulse, Pill,
  ShieldCheck, Stethoscope, Store, Truck,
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
// Premium CSS-gradient photo placeholder. Real photography (verified
// pharmacy / doctor / family at home) replaces this panel later.
const photoPanel =
  'relative overflow-hidden bg-[linear-gradient(165deg,var(--sw-olive)_0%,var(--sw-forest)_55%,var(--sw-forest-deep)_100%)]'

function PhotoDecor() {
  return (
    <>
      <span aria-hidden className="absolute -end-16 -top-24 h-72 w-72 rounded-full bg-sw-lime/35" />
      <span aria-hidden className="absolute -bottom-40 -start-16 h-72 w-[130%] rounded-[50%] bg-sw-lime/20" />
      <span aria-hidden className="absolute end-10 top-24 hidden h-96 w-96 rounded-full border border-white/40 lg:block" />
    </>
  )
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
    { icon: Pill, title: t('pub2.svc.med.t'), text: t('pub2.svc.med.d'), href: '/medicines', linkLabel: t('pub.hero.search'), sticker: t('pub.hero.badge') },
    { icon: Stethoscope, title: t('pub2.svc.doc.t'), text: t('pub2.svc.doc.d'), href: '/doctors', linkLabel: t('pub.svc3.l') },
    { icon: FlaskConical, title: t('pub2.svc.lab.t'), text: t('pub.svc4.d'), href: '/doctors', linkLabel: t('pub.svc4.l') },
    { icon: HeartPulse, title: t('pub2.svc.plan.t'), text: t('pub2.svc.plan.d'), href: '/app', linkLabel: t('pub2.svc.plan.l') },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))

  return (
    <div className="bg-sw-cream text-sw-ink">
      {/* HERO — nav (public-chrome) floats transparent over this panel */}
      <section className="px-3 pt-3 sm:px-5 sm:pt-5">
        <div className={`${photoPanel} mx-auto flex min-h-[34rem] max-w-[88rem] flex-col rounded-[2rem] text-white sm:min-h-[38rem]`}>
          <PhotoDecor />
          <div className="relative z-10 mt-auto flex flex-wrap items-end gap-8 px-5 pb-8 pt-36 sm:px-10 sm:pb-12">
            <div className="min-w-0 flex-1 basis-[26rem]">
              <Eyebrow tone="lime">{t('pub2.hero.eyebrow')}</Eyebrow>
              <h1 className="mt-4 max-w-2xl text-4xl font-medium leading-[1.14] tracking-tight sm:text-5xl lg:text-6xl">
                {t('pub2.hero.title')} <span className="text-sw-lime">{t('pub2.hero.accent')}</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/85">{t('pub.hero.sub')}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <ArrowButton href="/medicines" variant="lime">{t('pub.hero.search')}</ArrowButton>
                <a
                  href="#how"
                  className="pressable inline-flex min-h-14 items-center rounded-full border border-white/50 px-6 text-base font-semibold text-white transition hover:bg-white/10"
                >
                  {t('pub.hero.how')}
                </a>
              </div>
            </div>
            <FrostedCard padding="lg" className="w-full max-w-sm shrink-0 rounded-[1.75rem]">
              <Sticker tone="lime">
                <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
              </Sticker>
              <p className="mt-4 text-lg font-semibold leading-snug text-sw-forest">{t('pub.trust.licence').replace(/^✓\s*/, '')}</p>
              <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('pub2.hero.trustD')}</p>
              <ul className="mt-4 space-y-2 border-t border-sw-hairline pt-4 text-base font-medium text-sw-ink">
                {[t('pub.trust.rx'), t('pub.trust.voice'), t('pub.trust.emergency')].map((x) => (
                  <li key={x} className="flex items-center gap-2">
                    <Check className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                    {x.replace(/^✓\s*/, '')}
                  </li>
                ))}
              </ul>
            </FrostedCard>
          </div>
        </div>
      </section>

      {/* Voice / search entry — existing wiring, kept exactly */}
      <section className={`${wrap} pt-10 sm:pt-14`}>
        <div className="rounded-[2rem] border border-sw-hairline bg-sw-card p-5 sm:p-8">
          <VoiceToggleHome />
        </div>
      </section>

      {/* INTRO statement band */}
      <section className={`${wrap} relative overflow-hidden py-16 sm:py-24`}>
        <span aria-hidden className="pointer-events-none absolute -top-4 end-0 select-none text-[7rem] font-extrabold leading-none tracking-tight text-sw-forest/5 sm:text-[10rem]">
          Swasth
        </span>
        <div className="relative max-w-3xl">
          <Eyebrow>{t('pub2.intro.eyebrow')}</Eyebrow>
          <p className="mt-4 text-3xl font-medium leading-[1.28] tracking-tight text-sw-forest sm:text-[2.75rem]">
            {t('pub2.intro.statement')} <span className="text-sw-olive">{t('pub2.intro.accent')}</span>
          </p>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pub2.intro.sub')}</p>
          <div className="mt-8">
            <ArrowButton href="#how">{t('pub.hero.how')}</ArrowButton>
          </div>
        </div>
      </section>

      {/* WHY US — 3 pale cards + wide checklist panel */}
      <section className={`${wrap} pb-16 sm:pb-24`}>
        <SectionHeader eyebrow={t('pub2.why.eyebrow')} title={t('pub2.why.title')} accent={t('pub2.why.accent')} size="lg" />
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {why.map((c) => (
            <article key={c.n} className="rounded-[1.75rem] bg-sw-mint p-7">
              <p className="text-sm font-bold tracking-[0.16em] text-sw-forest">✦ {c.n}</p>
              <h3 className="mt-4 text-[1.35rem] font-semibold leading-snug text-sw-forest">{c.title}</h3>
              <p className="mt-2 text-base leading-relaxed text-sw-muted">{c.text}</p>
            </article>
          ))}
        </div>
        {/* Gradient placeholder — real pharmacy photo goes here. */}
        <div className={`${photoPanel} mt-4 flex min-h-72 items-center rounded-[2rem] p-5 sm:p-8`}>
          <PhotoDecor />
          <FrostedCard padding="lg" className="relative z-10 w-full max-w-md rounded-[1.75rem]">
            <p className="text-xl font-semibold text-sw-forest">{t('pub2.check.t')}</p>
            <ul className="mt-3">
              {checks.map((x) => (
                <li key={x} className="flex items-start gap-2.5 border-t border-sw-hairline py-3 text-base leading-relaxed text-sw-ink">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </FrostedCard>
        </div>
      </section>

      {/* HOW IT WORKS — staggered staircase on mint */}
      <section id="how" className="px-3 sm:px-5">
        <div className="relative mx-auto max-w-[88rem] overflow-hidden rounded-[2rem] bg-sw-mint px-5 py-14 sm:px-10 sm:py-20">
          <span aria-hidden className="pointer-events-none absolute -top-6 end-2 select-none text-[7rem] font-extrabold leading-none tracking-tight text-sw-forest/5 sm:text-[10rem]">
            Swasth
          </span>
          <div className="relative">
            <SectionHeader tone="mint" eyebrow={t('pub.how.title')} title={t('pub2.how.title')} accent={t('pub2.how.accent')} size="lg" />
            <div className="mt-12 grid gap-4 pb-2 md:grid-cols-3">
              {steps.map((s, i) => (
                <article
                  key={s.n}
                  className={`rounded-[1.75rem] bg-sw-card p-7 ${i === 1 ? 'md:translate-y-6' : ''} ${i === 2 ? 'md:translate-y-12' : ''}`}
                >
                  <p className="text-base font-bold tracking-[0.16em] text-sw-olive">{s.n}</p>
                  <h3 className="mt-4 text-[1.35rem] font-semibold leading-snug text-sw-forest">{s.title}</h3>
                  <p className="mt-2 text-base leading-relaxed text-sw-muted">{s.text}</p>
                </article>
              ))}
            </div>
            <div className="h-0 md:h-12" />
          </div>
        </div>
      </section>

      {/* SERVICES — 4 tall cards, no invented prices */}
      <section className={`${wrap} py-16 sm:py-24`}>
        <SectionHeader eyebrow={t('pub2.svc.eyebrow')} title={t('pub2.svc.title')} accent={t('pub2.svc.accent')} size="lg" />
        <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {services.map((s) => (
            <article key={s.title} className="flex flex-col overflow-hidden rounded-[1.75rem] border border-sw-hairline bg-sw-card">
              {/* Gradient placeholder — real service photo goes here. */}
              <div className={`${photoPanel} flex h-44 items-end p-5 text-white`}>
                <PhotoDecor />
                {s.sticker ? (
                  <Sticker className="absolute start-4 top-4 z-10">
                    <ShieldCheck aria-hidden /> {s.sticker}
                  </Sticker>
                ) : null}
                <span className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border border-white/60 bg-white/15">
                  <s.icon className="h-8 w-8" aria-hidden />
                </span>
              </div>
              <div className="flex flex-1 flex-col p-6">
                <h3 className="text-[1.35rem] font-semibold leading-snug text-sw-forest">{s.title}</h3>
                <p className="mt-2 flex-1 text-base leading-relaxed text-sw-muted">{s.text}</p>
                <Link
                  href={s.href}
                  className="pressable mt-5 flex min-h-12 items-center justify-between gap-3 rounded-b-[1.75rem] border-t border-sw-hairline pt-4 text-base font-bold text-sw-forest"
                >
                  {s.linkLabel}
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
                    <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
                  </span>
                </Link>
              </div>
            </article>
          ))}
        </div>
        <div className="mt-6 flex items-start gap-3 rounded-[1.75rem] bg-sw-mint p-6 text-base leading-relaxed text-sw-forest">
          <CalendarCheck className="mt-0.5 h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
          <p>{t('pub.safety')}</p>
        </div>
      </section>

      {/* TESTIMONIALS — honest placeholder until real, consented stories exist */}
      <section className="px-3 sm:px-5">
        <div className="mx-auto max-w-[88rem] rounded-[2rem] bg-sw-forest px-5 py-14 text-white sm:px-10 sm:py-20">
          <SectionHeader
            tone="dark"
            size="lg"
            eyebrow={t('pub2.testi.eyebrow')}
            title={t('pub2.testi.title')}
            accent={t('pub2.testi.accent')}
          />
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {[t('pub2.testi.placeholder'), t('pub2.testi.placeholder2')].map((x) => (
              <div key={x} className="rounded-[1.75rem] border border-dashed border-white/35 bg-white/5 p-7">
                <p className="text-lg leading-relaxed text-white/90">{x}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PARTNERS */}
      <section className={`${wrap} py-16 sm:py-24`}>
        <SectionHeader eyebrow={t('pub.foot.partners')} title={t('reg.home.t')} copy={t('reg.home.d')} size="lg" />
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Store, label: t('reg.role.pharmacy'), href: '/register?role=PHARMACY' },
            { icon: Stethoscope, label: t('reg.role.doctor'), href: '/register?role=DOCTOR' },
            { icon: FlaskConical, label: t('reg.role.lab'), href: '/register?role=LAB' },
            { icon: Truck, label: t('reg.role.delivery'), href: '/register?role=DELIVERY' },
          ].map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="pressable group rounded-[1.75rem] border border-sw-hairline bg-sw-card p-7 transition hover:bg-sw-sage"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <c.icon className="h-8 w-8" aria-hidden />
              </span>
              <span className="mt-5 block text-xl font-semibold text-sw-forest">{c.label}</span>
              <span className="mt-2 flex min-h-12 items-center justify-between text-base font-bold text-sw-forest">
                {t('reg.submit')}
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
                  <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
                </span>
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
          <Link href="/help" className="inline-flex min-h-12 items-center font-bold text-sw-olive hover:underline">
            {t('pub.faq.help')}
          </Link>
        </p>
      </section>

      {/* FINAL CTA — gradient placeholder for a real photo */}
      <section className="px-3 pb-6 sm:px-5">
        <div className={`${photoPanel} mx-auto flex min-h-80 max-w-[88rem] flex-col justify-end rounded-[2rem] p-6 text-white sm:p-10`}>
          <PhotoDecor />
          <div className="relative z-10">
            <h2 className="max-w-xl text-3xl font-medium leading-[1.2] tracking-tight sm:text-[2.75rem]">
              {t('pub2.final.title')} <span className="text-sw-lime">{t('pub2.final.accent')}</span>
            </h2>
            <div className="mt-7">
              <ArrowButton href="/app" variant="lime">{t('pub.nav.openApp')}</ArrowButton>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
