'use client'
// Clevaro-structure homepage (Dribbble research): dark trust hero, visible
// headline with lime highlight, visual panel with trust badges, white
// service cards, dark feature section, partner arch cards, CTA banner.
// Structure seekha, copy nahi — Swasth ki apni voice pehchan.
import Link from 'next/link'
import { BellRing, CalendarCheck, Check, FlaskConical, Mic, Pill, Search, ShieldCheck, Stethoscope, Store, Truck } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'
import { FaqList } from './_components'

export function HomeSections() {
  const t = useT()
  const steps = [
    { icon: Search, title: t('pub.step1.t'), text: t('pub.step1.d') },
    { icon: BellRing, title: t('pub.step2.t'), text: t('pub.step2.d') },
    { icon: ShieldCheck, title: t('pub.step3.t'), text: t('pub.step3.d') },
    { icon: Truck, title: t('pub.step4.t'), text: t('pub.step4.d') },
  ]
  const services = [
    { icon: Pill, title: t('pub.svc1.t'), text: t('pub.svc1.d'), href: '/medicines', linkLabel: t('pub.svc1.l'), band: 'bg-[#4a6428]' },
    { icon: Store, title: t('pub.svc2.t'), text: t('pub.svc2.d'), href: '/pharmacies', linkLabel: t('pub.svc2.l'), band: 'bg-[#3f5a22]' },
    { icon: Stethoscope, title: t('pub.svc3.t'), text: t('pub.svc3.d'), href: '/doctors', linkLabel: t('pub.svc3.l'), band: 'bg-[#2e4a22]' },
    { icon: FlaskConical, title: t('pub.svc4.t'), text: t('pub.svc4.d'), href: '/doctors', linkLabel: t('pub.svc4.l'), band: 'bg-[#6b8a3f]' },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))
  const trust = [t('pub.trust.licence'), t('pub.trust.rx'), t('pub.trust.voice'), t('pub.trust.emergency')]
  return (
    <>
      {/* HERO — Clevaro: headline left, visual right, badges on visual */}
      <section className="px-3 pt-3 sm:px-5 sm:pt-5"><div className="mx-auto max-w-7xl overflow-hidden rounded-[2rem] bg-[#2e4a22] text-white shadow-[0_30px_80px_rgb(28_43_22/0.35)]">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-12 md:py-16 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#b7e26b]">{t('pub.tagline')}</p>
            <h1 className="display-serif mt-3 text-4xl font-bold leading-[1.05] md:text-6xl">{t('pub.hero.title').split('?')[0]}? <span className="bg-[#c6f135] px-2 text-[#1c2b16] [box-decoration-break:clone]">{t('pub.hero.title').split('?').slice(1).join('?').trim()}</span></h1>
            <div className="mt-7 rounded-3xl bg-white p-4 text-foreground shadow-[0_24px_60px_rgb(0_0_0/0.35)] sm:p-5">
              <VoiceToggleHome />
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
              {trust.map((x) => (
                <li key={x} className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-[#b7e26b]" aria-hidden />{x}</li>
              ))}
            </ul>
          </div>
          {/* Visual panel — photo ki jagah apni aangan scene, badges overlay */}
          <div className="relative mx-auto w-full max-w-md lg:max-w-none" aria-hidden>
            <div className="arch relative overflow-hidden bg-gradient-to-b from-[#fdf3d8] via-[#f7e8bd] to-[#dcebc8] px-8 pb-0 pt-12">
              <div className="absolute right-8 top-8 h-16 w-16 rounded-full bg-[#e9a426]" />
              <svg viewBox="0 0 320 240" className="relative mx-auto w-full max-w-sm" role="presentation">
                <path d="M40 210 L160 90 L280 210 Z" fill="#4a6428" />
                <rect x="85" y="150" width="150" height="70" fill="#fffdf8" />
                <path d="M135 220 v-45 a25 25 0 0 1 50 0 v45 Z" fill="#2e4a22" />
                <circle cx="160" cy="128" r="17" fill="#b7e26b" />
                <path d="M20 228 q60-14 120 0 t160 0" stroke="#1d5c8a" strokeWidth="5" fill="none" strokeLinecap="round" />
              </svg>
              <div className="relative mx-auto -mt-2 flex h-20 w-20 items-center justify-center rounded-full bg-[#4a6428] text-white shadow-[0_16px_40px_rgb(11_61_44/0.45)]">
                <Mic className="h-9 w-9" />
              </div>
              <div className="h-8" />
            </div>
            <div className="absolute -left-2 top-10 rounded-2xl bg-white px-4 py-3 text-[#1c2b16] shadow-[0_16px_40px_rgb(0_0_0/0.25)] sm:left-4">
              <p className="text-lg font-bold leading-none">112</p>
              <p className="mt-1 text-xs font-semibold text-muted-foreground">{t('pub.trust.emergency')}</p>
            </div>
            <div className="absolute -right-2 bottom-16 rounded-2xl bg-white px-4 py-3 text-[#1c2b16] shadow-[0_16px_40px_rgb(0_0_0/0.25)] sm:right-4">
              <p className="inline-flex items-center gap-1.5 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-[#4a6428]" />{t('pub.trust.licence')}</p>
            </div>
          </div>
        </div></div>
      </section>

      {/* SERVICES — Clevaro white cards, color band top */}
      <section className="mx-auto max-w-6xl px-5 py-14 md:py-20">
        <h2 className="display-serif text-3xl font-bold md:text-4xl">{t('pub.svc.title')}</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {services.map((s) => (
            <article key={s.title} className="overflow-hidden rounded-3xl border border-border bg-card shadow-[0_10px_36px_rgb(74_52_20/0.08)]">
              <div className={`${s.band} flex h-28 items-end p-5 text-white`}>
                <s.icon className="h-10 w-10" aria-hidden />
              </div>
              <div className="p-5">
                <h3 className="text-lg font-bold">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                <Link href={s.href} className="mt-4 inline-flex min-h-12 items-center rounded-full bg-[#2e4a22] px-5 py-2.5 text-sm font-bold text-white">{s.linkLabel} →</Link>
              </div>
            </article>
          ))}
        </div>
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-border bg-secondary p-5 text-sm text-warning">
          <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>{t('pub.safety')}</p>
        </div>
      </section>

      {/* HOW — Clevaro dark feature section */}
      <section className="bg-[#2e4a22] text-white">
        <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
          <h2 className="display-serif text-3xl font-bold md:text-4xl">{t('pub.how.title')}</h2>
          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <article key={s.title} className="border-t-2 border-[#b7e26b]/60 pt-5">
                <div className="flex items-center justify-between">
                  <s.icon className="h-8 w-8 text-[#b7e26b]" aria-hidden />
                  <span className="display-serif text-4xl font-bold text-white/25" aria-hidden>{i + 1}</span>
                </div>
                <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-white/85">{s.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* PARTNERS */}
      <section className="mx-auto max-w-6xl px-5 py-14 md:py-20">
        <h2 className="display-serif text-3xl font-bold md:text-4xl">{t('reg.home.t')}</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">{t('reg.home.d')}</p>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Store, label: t('reg.role.pharmacy'), href: '/register?role=PHARMACY' },
            { icon: Stethoscope, label: t('reg.role.doctor'), href: '/register?role=DOCTOR' },
            { icon: FlaskConical, label: t('reg.role.lab'), href: '/register?role=LAB' },
            { icon: Truck, label: t('reg.role.delivery'), href: '/register?role=DELIVERY' },
          ].map((c) => (
            <Link key={c.href} href={c.href} className="rounded-3xl border border-border bg-card p-6 text-center shadow-[0_10px_36px_rgb(74_52_20/0.08)]">
              <span className="arch mx-auto flex h-20 w-20 items-center justify-center bg-primary/10 text-primary"><c.icon className="h-9 w-9" aria-hidden /></span>
              <p className="mt-3 text-lg font-bold">{c.label}</p>
              <p className="mt-1 text-sm font-semibold text-primary">{t('reg.submit')} →</p>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA BANNER — Clevaro bottom banner */}
      <section className="mx-auto max-w-6xl px-5 pb-14">
        <div className="overflow-hidden rounded-[2rem] bg-[#b7e26b] px-6 py-10 text-center text-[#1c2b16] md:py-14">
          <h2 className="display-serif mx-auto max-w-2xl text-3xl font-bold md:text-4xl">{t('pub.hero.title')}</h2>
          <Link href="/app" className="mt-6 inline-flex min-h-14 items-center rounded-full bg-[#2e4a22] px-8 py-3.5 font-bold text-white">{t('pub.nav.openApp')} →</Link>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 pb-16">
        <h2 className="display-serif text-3xl font-bold md:text-4xl">{t('pub.faq.title')}</h2>
        <div className="mt-6"><FaqList items={faqs} /></div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t('pub.faq.more')}{' '}
          <Link href="/help" className="font-semibold text-primary hover:underline">{t('pub.faq.help')}</Link>
        </p>
      </section>
    </>
  )
}
