import Link from 'next/link'
import {
  BellRing,
  CalendarCheck,
  FlaskConical,
  Pill,
  Search,
  ShieldCheck,
  Stethoscope,
  Store,
  Truck,
} from 'lucide-react'
import {
  CtaRow,
  FaqList,
  JsonLd,
  PublicShell,
  faqJsonLd,
  publicMetadata,
  type FaqItem,
} from './_components'
import { getSiteUrl } from '@/lib/routes'
import { VoiceToggleHome } from '@/components/app/patient/voice-toggle-home'

export const metadata = publicMetadata({
  title: 'Find medicine — from a verified pharmacy near you',
  description:
    'Find medicine on Swasth, send a request to verified pharmacies if out of stock, get prescriptions verified by a pharmacist, and book doctor appointments and lab tests — for villages and small towns.',
  path: '/',
})

const FAQS: FaqItem[] = [
  {
    q: 'My medicine is not available at a nearby pharmacy. How will Swasth help?',
    a: 'Search the medicine name in the app. If a pharmacy shows stock, order from there. If no stock shows, send one request — it goes to verified pharmacies in the network, and whoever has the medicine replies with availability and price.',
  },
  {
    q: 'Can I get prescription medicine without a prescription?',
    a: 'No. Medicines that need a prescription are never given without a valid prescription and pharmacist verification. Upload your prescription in the app; the pharmacist checks it before proceeding.',
  },
  {
    q: 'Will medicine come home, or do I collect it from the pharmacy?',
    a: 'It depends on the pharmacy and your area. Where delivery is available, the order comes home; otherwise pickup is offered. Options are shown clearly while ordering.',
  },
  {
    q: 'What do I need to use Swasth?',
    a: 'Just say what you need. Login only when required — a code comes to your email, no password to remember. There is no mobile-number login. With an account you can search medicine, send requests, and book doctor appointments and lab tests.',
  },
  {
    q: 'How does my pharmacy join Swasth?',
    a: 'Fill in your pharmacy and licence details on the pharmacy register page. After verification, your pharmacy can see patient medicine requests, manage inventory, and take orders.',
  },
]

const STEPS = [
  {
    icon: Search,
    title: '1. Search medicine',
    text: 'Search by name, brand or salt and see which verified pharmacy near you has stock.',
  },
  {
    icon: BellRing,
    title: '2. Not found? Send a request',
    text: 'If no stock shows, one request goes to network pharmacies — whoever has it, replies.',
  },
  {
    icon: ShieldCheck,
    title: '3. Pharmacist verification',
    text: 'Prescription medicine is given only after a pharmacist checks a valid prescription.',
  },
  {
    icon: Truck,
    title: '4. Pickup or delivery',
    text: 'Home delivery where available, otherwise pharmacy pickup — shown clearly at order time.',
  },
]

const SERVICES = [
  {
    icon: Pill,
    title: 'Medicine search and request',
    text: 'Search by brand, generic or salt. If out of stock, request pharmacies for availability and price.',
    href: '/medicines',
    linkLabel: 'How medicine search works',
  },
  {
    icon: Store,
    title: 'Verified pharmacy network',
    text: 'Only licence-verified pharmacies join the network, so medicine is genuine and dispensed correctly.',
    href: '/pharmacies',
    linkLabel: 'About the pharmacy network',
  },
  {
    icon: Stethoscope,
    title: 'Doctor appointment',
    text: 'Find a doctor, book an appointment, and keep digital prescriptions safe in your records.',
    href: '/doctors',
    linkLabel: 'Doctor and lab services',
  },
  {
    icon: FlaskConical,
    title: 'Lab test',
    text: 'Book tests at nearby labs and keep reports in your health records.',
    href: '/doctors',
    linkLabel: 'How to book a lab test',
  },
]

export default function PublicHomePage() {
  const siteUrl = getSiteUrl()
  return (
    <PublicShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              name: 'Swasth',
              url: siteUrl,
              logo: `${siteUrl}/logo.svg`,
              description:
                'Rural healthcare platform: medicine discovery, verified pharmacy network, doctor appointments and lab tests for rural India.',
            },
            {
              '@type': 'WebSite',
              name: 'Swasth',
              url: siteUrl,
              inLanguage: 'en-IN',
            },
          ],
        }}
      />
      <JsonLd data={faqJsonLd(FAQS)} />

      {/* Hero */}
      {/* Voice-first first screen: speak your need, no login wall.
          Skilled users keep normal navigation right below. */}
      <section className="aangan-dots bg-gradient-to-b from-primary/10 via-background to-background">
        <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
          <h1 className="sr-only">Medicine not available? Say what you need — search a verified pharmacy near you.</h1>
          <VoiceToggleHome />
          <div className="trust-strip mt-6"><span>✓ Licence-verified pharmacies</span><span>✓ Pharmacist-checked prescriptions</span><span>✓ Speak in your language</span><span>Emergency: 112</span></div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">How it works</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <article key={step.title} className="rounded-xl border border-border/60 bg-background p-5">
              <step.icon className="h-6 w-6 text-primary" aria-hidden />
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Services */}
      <section className="border-y border-border/60 bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">What you get on Swasth</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {SERVICES.map((service) => (
              <article key={service.title} className="rounded-xl border border-border/60 bg-background p-6">
                <service.icon className="h-7 w-7 text-primary" aria-hidden />
                <h3 className="mt-3 text-lg font-semibold">{service.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{service.text}</p>
                <Link href={service.href} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
                  {service.linkLabel} →
                </Link>
              </article>
            ))}
          </div>
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-secondary p-5 text-sm text-warning dark:border-border dark:bg-secondary dark:text-warning">
            <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p>
              <strong>Safety first:</strong> prescription medicines are never given without a valid prescription and pharmacist verification. This rule applies to every order — no shortcuts.
            </p>
          </div>
        </div>
      </section>

      {/* Partner CTA */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-8 md:grid-cols-2 md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Do you own a pharmacy?</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Join Swasth to receive medicine requests from nearby patients, manage inventory and orders in one place, and reach patients who cannot come to your shop. Pharmacies join the network only after licence verification.
            </p>
          </div>
          <CtaRow
            primary={{ href: '/pharmacy-register', label: 'Register your pharmacy' }}
            secondary={{ href: '/pharmacies', label: 'Learn more' }}
          />
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 pb-16">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Common questions</h2>
        <div className="mt-6">
          <FaqList items={FAQS} />
        </div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          More questions?{' '}
          <Link href="/help" className="font-medium text-primary hover:underline">
            See the help page
          </Link>
        </p>
      </section>
    </PublicShell>
  )
}
