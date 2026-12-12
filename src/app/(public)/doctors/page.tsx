import Link from 'next/link'
import { CalendarCheck, FileText, FlaskConical, Stethoscope } from 'lucide-react'
import { CtaRow, FaqList, JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'

export const metadata = publicMetadata({
  title: 'Doctor Appointment और Lab Test',
  description:
    'Swasth पर doctor खोजकर appointment book करें, digital prescription अपने health records में रखें, और आस-पास की labs में test book करें — गाँव और छोटे शहरों के मरीज़ों के लिए।',
  path: '/doctors',
})

const FAQS: FaqItem[] = [
  {
    q: 'Appointment कैसे book करूँ?',
    a: 'Login के बाद Doctors में जाकर doctor चुनिए और उपलब्ध समय में appointment book कीजिए। आपकी appointments app में दिखती रहती हैं, ताकि समय याद रहे।',
  },
  {
    q: 'Prescription कहाँ मिलेगा?',
    a: 'Doctor का दिया digital prescription आपके health records में सुरक्षित रहता है। उसी prescription से आप Swasth पर दवा भी खोज और मँगा सकते हैं — pharmacist उसे जाँचकर दवा देता है।',
  },
  {
    q: 'Lab test कैसे book होगा?',
    a: 'Labs में जाकर आस-पास की lab और test चुनिए और booking कीजिए। आपके lab orders और उनकी स्थिति app में दिखती है।',
  },
  {
    q: 'मैं doctor हूँ — Swasth से कैसे जुड़ूँ?',
    a: 'Login करके अपना clinic setup कीजिए। उसके बाद आप appointments देख सकते हैं, मरीज़ों को digital prescription दे सकते हैं और अपने records संभाल सकते हैं। जुड़ने में दिक्कत हो तो मदद पेज देखें।',
  },
  {
    q: 'आपातकाल में क्या करूँ?',
    a: 'आपातकाल में app का इंतज़ार न करें — तुरंत 112 पर कॉल करें या नज़दीकी अस्पताल जाएँ। Swasth appointment और दवा खोज की सेवा है, आपातकालीन सेवा नहीं।',
  },
]

const FEATURES = [
  {
    icon: CalendarCheck,
    title: 'Appointment book करें',
    text: 'Doctor चुनिए, समय तय कीजिए — appointment की जानकारी app में सुरक्षित रहती है।',
  },
  {
    icon: FileText,
    title: 'Digital prescription',
    text: 'Prescription आपके records में रहता है — खोने का डर नहीं, और उसी से दवा भी मँगाई जा सकती है।',
  },
  {
    icon: FlaskConical,
    title: 'Lab test booking',
    text: 'आस-पास की labs में test book कीजिए और orders की स्थिति app में देखिए।',
  },
  {
    icon: Stethoscope,
    title: 'Doctors के लिए clinic setup',
    text: 'Doctor अपना clinic setup करके appointments और prescriptions एक जगह संभाल सकते हैं।',
  },
]

export default function PublicDoctorsPage() {
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <section className="mx-auto max-w-6xl px-4 py-14">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Stethoscope className="h-3.5 w-3.5" aria-hidden /> Doctor और lab
        </p>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl">
          Doctor से मिलना और lab test — बिना भाग-दौड़ के
        </h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground md:text-lg">
          गाँव से शहर जाकर appointment और test की जानकारी लेना समय और पैसा दोनों खाता है। Swasth पर doctor
          appointment और lab test book कीजिए, prescription और reports अपने records में रखिए, और ज़रूरत की दवा भी
          वहीं से खोजिए।
        </p>
        <div className="mt-7">
          <CtaRow
            primary={{ href: '/app/doctors', label: 'Doctor खोजें' }}
            secondary={{ href: '/app/labs', label: 'Lab test देखें' }}
          />
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <article key={feature.title} className="rounded-xl border border-border/60 p-6">
              <feature.icon className="h-7 w-7 text-primary" aria-hidden />
              <h2 className="mt-3 text-lg font-semibold">{feature.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{feature.text}</p>
            </article>
          ))}
        </div>

        <div className="mt-8 rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm leading-relaxed text-destructive dark:border-destructive/40 dark:bg-destructive/10 dark:text-destructive">
          <h2 className="text-base font-semibold">आपातकाल में</h2>
          <p className="mt-1.5">
            सीने में दर्द, साँस की तकलीफ़, बेहोशी या गंभीर चोट जैसी स्थिति में app का इंतज़ार न करें। तुरंत{' '}
            <a href="tel:112" className="font-semibold underline">112</a> पर कॉल करें या नज़दीकी अस्पताल जाएँ।
          </p>
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">आम सवाल</h2>
        <div className="mt-6 max-w-3xl">
          <FaqList items={FAQS} />
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          दवा भी चाहिए?{' '}
          <Link href="/medicines" className="font-medium text-primary hover:underline">
            दवा खोज के बारे में जानें
          </Link>
        </p>
      </section>
    </PublicShell>
  )
}
