'use client'
// Full homepage body via i18n: language toggle changes EVERYTHING (papa).
import Link from 'next/link'
import { BellRing, CalendarCheck, FlaskConical, Pill, Search, ShieldCheck, Stethoscope, Store, Truck } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'
import { CtaRow, FaqList } from './_components'

export function HomeSections() {
  const t = useT()
  const steps = [
    { icon: Search, title: t('pub.step1.t'), text: t('pub.step1.d') },
    { icon: BellRing, title: t('pub.step2.t'), text: t('pub.step2.d') },
    { icon: ShieldCheck, title: t('pub.step3.t'), text: t('pub.step3.d') },
    { icon: Truck, title: t('pub.step4.t'), text: t('pub.step4.d') },
  ]
  const services = [
    { icon: Pill, title: t('pub.svc1.t'), text: t('pub.svc1.d'), href: '/medicines', linkLabel: t('pub.svc1.l') },
    { icon: Store, title: t('pub.svc2.t'), text: t('pub.svc2.d'), href: '/pharmacies', linkLabel: t('pub.svc2.l') },
    { icon: Stethoscope, title: t('pub.svc3.t'), text: t('pub.svc3.d'), href: '/doctors', linkLabel: t('pub.svc3.l') },
    { icon: FlaskConical, title: t('pub.svc4.t'), text: t('pub.svc4.d'), href: '/doctors', linkLabel: t('pub.svc4.l') },
  ]
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`pub.faq${n}.q`), a: t(`pub.faq${n}.a`) }))
  return (
    <>
      <section className="aangan-dots bg-gradient-to-b from-primary/10 via-background to-background">
        <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
          <h1 className="sr-only">{t('pub.hero.title')}</h1>
          <VoiceToggleHome />
          <div className="trust-strip mt-6"><span>{t('pub.trust.licence')}</span><span>{t('pub.trust.rx')}</span><span>{t('pub.trust.voice')}</span><span>{t('pub.trust.emergency')}</span></div>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{t('pub.how.title')}</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <article key={s.title} className="rounded-2xl border border-border/60 bg-card p-5 shadow-parcha">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><s.icon className="h-6 w-6" aria-hidden /></span>
              <h3 className="mt-3 font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="border-y border-border/60 bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{t('pub.svc.title')}</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {services.map((s) => (
              <article key={s.title} className="rounded-2xl border border-border/60 bg-card p-6 shadow-parcha">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><s.icon className="h-6 w-6" aria-hidden /></span>
                <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                <Link href={s.href} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">{s.linkLabel} →</Link>
              </article>
            ))}
          </div>
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-secondary p-5 text-sm text-warning">
            <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p>{t('pub.safety')}</p>
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{t('reg.home.t')}</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">{t('reg.home.d')}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Store, label: t('reg.role.pharmacy'), href: '/register?role=PHARMACY' },
            { icon: Stethoscope, label: t('reg.role.doctor'), href: '/register?role=DOCTOR' },
            { icon: FlaskConical, label: t('reg.role.lab'), href: '/register?role=LAB' },
            { icon: Truck, label: t('reg.role.delivery'), href: '/register?role=DELIVERY' },
          ].map((c) => (
            <Link key={c.href} href={c.href} className="group rounded-2xl border border-border/60 bg-card p-6 shadow-parcha transition hover:border-primary/50">
              <c.icon className="h-8 w-8 text-primary" aria-hidden />
              <p className="mt-3 text-lg font-semibold">{c.label}</p>
              <p className="mt-1 text-sm font-medium text-primary">{t('reg.submit')} →</p>
            </Link>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 pb-16">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{t('pub.faq.title')}</h2>
        <div className="mt-6"><FaqList items={faqs} /></div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t('pub.faq.more')}{' '}
          <Link href="/help" className="font-medium text-primary hover:underline">{t('pub.faq.help')}</Link>
        </p>
      </section>
    </>
  )
}
