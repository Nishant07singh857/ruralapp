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

export const metadata = publicMetadata({
  title: 'दवा खोजें — आस-पास की Verified Pharmacy से',
  description:
    'Swasth पर दवा खोजें, stock न हो तो verified pharmacies को request भेजें, prescription pharmacist से verify करवाएँ, और doctor appointment व lab test book करें — गाँव और छोटे शहरों के लिए।',
  path: '/',
})

const FAQS: FaqItem[] = [
  {
    q: 'मेरी दवा आस-पास की pharmacy में नहीं मिल रही, Swasth कैसे मदद करेगा?',
    a: 'App में दवा का नाम खोजिए। अगर किसी pharmacy के पास stock दिखता है तो वहीं से order कर सकते हैं। अगर stock नहीं दिखता, तो एक request भेजिए — वह request नेटवर्क की verified pharmacies तक जाती है और जिसके पास दवा होती है, वह उपलब्धता और कीमत के साथ जवाब देती है।',
  },
  {
    q: 'क्या बिना prescription के prescription वाली दवा मिल जाएगी?',
    a: 'नहीं। जिन दवाओं के लिए prescription ज़रूरी है, वे बिना valid prescription और pharmacist की verification के नहीं दी जातीं। आप app में prescription upload कर सकते हैं; pharmacist उसे जाँचकर ही आगे बढ़ाता है।',
  },
  {
    q: 'दवा घर तक पहुँचेगी या pharmacy से लेनी होगी?',
    a: 'यह pharmacy और आपके इलाके पर निर्भर करता है। जहाँ delivery उपलब्ध है वहाँ order घर तक पहुँचाया जाता है, वरना pharmacy से pickup का विकल्प मिलता है। Order करते समय उपलब्ध विकल्प साफ़ दिखता है।',
  },
  {
    q: 'Swasth इस्तेमाल करने के लिए क्या चाहिए?',
    a: 'एक mobile number चाहिए — login OTP से होता है, password याद रखने की ज़रूरत नहीं। Account बनाकर आप दवा खोज सकते हैं, request भेज सकते हैं, doctor appointment और lab test भी book कर सकते हैं।',
  },
  {
    q: 'मेरी pharmacy Swasth से कैसे जुड़े?',
    a: 'Pharmacy register पेज पर अपनी pharmacy की जानकारी और licence details भरिए। Verification के बाद आपकी pharmacy मरीज़ों की दवा requests देख सकेगी, inventory संभाल सकेगी और orders ले सकेगी।',
  },
]

const STEPS = [
  {
    icon: Search,
    title: '1. दवा खोजें',
    text: 'नाम, brand या salt से खोजिए और देखिए आस-पास की कौन-सी verified pharmacy के पास stock है।',
  },
  {
    icon: BellRing,
    title: '2. न मिले तो request भेजें',
    text: 'Stock न दिखे तो एक request नेटवर्क की pharmacies तक जाती है — जिसके पास दवा है, वह जवाब देता है।',
  },
  {
    icon: ShieldCheck,
    title: '3. Pharmacist verification',
    text: 'Prescription वाली दवा pharmacist के valid prescription जाँचने के बाद ही दी जाती है।',
  },
  {
    icon: Truck,
    title: '4. Pickup या delivery',
    text: 'जहाँ उपलब्ध हो वहाँ घर तक delivery, वरना pharmacy से pickup — विकल्प order के समय साफ़ दिखता है।',
  },
]

const SERVICES = [
  {
    icon: Pill,
    title: 'दवा खोज और request',
    text: 'Brand, generic या salt से खोजें। Stock न हो तो pharmacies को request भेजकर उपलब्धता और कीमत जानें।',
    href: '/medicines',
    linkLabel: 'दवा खोज कैसे काम करती है',
  },
  {
    icon: Store,
    title: 'Verified pharmacy नेटवर्क',
    text: 'Licence-verified pharmacies ही नेटवर्क में आती हैं, ताकि दवा असली और सही तरीके से मिले।',
    href: '/pharmacies',
    linkLabel: 'Pharmacy नेटवर्क के बारे में',
  },
  {
    icon: Stethoscope,
    title: 'Doctor appointment',
    text: 'Doctor खोजें, appointment book करें और digital prescription अपने records में सुरक्षित रखें।',
    href: '/doctors',
    linkLabel: 'Doctor और lab सेवाएँ',
  },
  {
    icon: FlaskConical,
    title: 'Lab test',
    text: 'आस-पास की labs में test book करें और reports अपने health records में रखें।',
    href: '/doctors',
    linkLabel: 'Lab test कैसे book करें',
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
              inLanguage: 'hi-IN',
            },
          ],
        }}
      />
      <JsonLd data={faqJsonLd(FAQS)} />

      {/* Hero */}
      <section className="bg-gradient-to-br from-emerald-50 via-background to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/30">
        <div className="mx-auto max-w-6xl px-4 py-14 md:py-20">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> सिर्फ़ verified pharmacies
          </p>
          <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            दवा नहीं मिल रही? आस-पास की verified pharmacy से खोजिए।
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
            गाँव में अक्सर ज़रूरी दवा एक दुकान पर नहीं मिलती और दूसरी दुकान दूर होती है। Swasth पर दवा खोजिए —
            stock न हो तो request भेजिए, नेटवर्क की pharmacies उपलब्धता और कीमत के साथ जवाब देंगी। साथ में doctor
            appointment और lab test भी।
          </p>
          <div className="mt-7">
            <CtaRow
              primary={{ href: '/app/medicines', label: 'दवा खोजें' }}
              secondary={{ href: '/help', label: 'कैसे काम करता है?' }}
            />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Mobile number से OTP login — password याद रखने की ज़रूरत नहीं।
          </p>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">कैसे काम करता है</h2>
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
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Swasth पर क्या-क्या मिलता है</h2>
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
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p>
              <strong>सुरक्षा पहले:</strong> prescription वाली दवाएँ बिना valid prescription और pharmacist की
              verification के नहीं दी जातीं। यह नियम हर order पर लागू होता है — कोई shortcut नहीं।
            </p>
          </div>
        </div>
      </section>

      {/* Partner CTA */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-8 md:grid-cols-2 md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight md:text-3xl">आपकी pharmacy है?</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Swasth से जुड़कर आस-पास के मरीज़ों की दवा requests पाइए, अपनी inventory और orders एक जगह संभालिए,
              और उन मरीज़ों तक पहुँचिए जो आपकी दुकान तक आ नहीं पाते। Licence verification के बाद ही pharmacy
              नेटवर्क में शामिल होती है।
            </p>
          </div>
          <CtaRow
            primary={{ href: '/pharmacy-register', label: 'Pharmacy register करें' }}
            secondary={{ href: '/pharmacies', label: 'और जानें' }}
          />
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 pb-16">
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">आम सवाल</h2>
        <div className="mt-6">
          <FaqList items={FAQS} />
        </div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          और सवाल हैं?{' '}
          <Link href="/help" className="font-medium text-primary hover:underline">
            मदद पेज देखें
          </Link>
        </p>
      </section>
    </PublicShell>
  )
}
