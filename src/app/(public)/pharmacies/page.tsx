import Link from 'next/link'
import { BellRing, Boxes, ClipboardList, ShieldCheck, Store, Wallet } from 'lucide-react'
import { CtaRow, FaqList, JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'

export const metadata = publicMetadata({
  title: 'Verified Pharmacy नेटवर्क — मरीज़ों और Pharmacies के लिए',
  description:
    'Swasth का pharmacy नेटवर्क licence-verified pharmacies का है। मरीज़ आस-पास की pharmacy से दवा पाते हैं; pharmacies दवा requests, inventory और orders एक जगह संभालती हैं। अपनी pharmacy register करें।',
  path: '/pharmacies',
})

const FAQS: FaqItem[] = [
  {
    q: 'क्या हर pharmacy Swasth पर आ सकती है?',
    a: 'नहीं। सिर्फ़ वही pharmacy नेटवर्क में शामिल होती है जिसका licence verify हो जाए। Verification के बिना कोई pharmacy मरीज़ों की requests नहीं देख सकती और order नहीं ले सकती।',
  },
  {
    q: 'Pharmacy register करने के लिए क्या चाहिए?',
    a: 'Pharmacy की बुनियादी जानकारी और licence details चाहिए। Register पेज पर जानकारी भरिए — verification पूरा होने के बाद आपका pharmacy dashboard खुल जाएगा।',
  },
  {
    q: 'मरीज़ की request मेरे पास कैसे आएगी?',
    a: 'जब आस-पास का मरीज़ ऐसी दवा खोजता है जिसका stock नहीं दिखता, तो वह request भेजता है। वह request नेटवर्क की pharmacies को दिखती है। आपके पास दवा हो तो कीमत और pickup/delivery विकल्प के साथ जवाब दीजिए — मरीज़ चुने तो order आपके पास आता है।',
  },
  {
    q: 'Inventory संभालना कितना मुश्किल है?',
    a: 'Dashboard में दवा जोड़ना, stock बदलना और bulk import — सब उपलब्ध है। Inventory सही रखने से आपकी pharmacy खोज में सही दिखती है और बेकार की requests कम आती हैं।',
  },
  {
    q: 'मैं मरीज़ हूँ — मुझे pharmacy कैसे चुननी है?',
    a: 'दवा खोजने पर आस-पास की verified pharmacies और उनका stock दिखता है। Request भेजने पर pharmacies कीमत के साथ जवाब देती हैं — आप कीमत, दूरी और pickup/delivery देखकर चुन सकते हैं।',
  },
]

const PHARMACY_BENEFITS = [
  {
    icon: BellRing,
    title: 'दवा requests पाइए',
    text: 'आस-पास के मरीज़ जिन दवाओं को खोज रहे हैं, उनकी requests सीधे आपके dashboard में आती हैं।',
  },
  {
    icon: Boxes,
    title: 'Inventory एक जगह',
    text: 'Stock जोड़िए, बदलिए या bulk import कीजिए — ताकि खोज में आपकी pharmacy सही जानकारी के साथ दिखे।',
  },
  {
    icon: ClipboardList,
    title: 'Orders संभालिए',
    text: 'Order स्वीकार करना, prescription जाँचना और pickup/delivery की स्थिति — सब एक ही जगह।',
  },
  {
    icon: Wallet,
    title: 'कमाई का हिसाब',
    text: 'Orders और earnings का रिकॉर्ड dashboard में रहता है, ताकि हिसाब साफ़ रहे।',
  },
]

export default function PublicPharmaciesPage() {
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <section className="mx-auto max-w-6xl px-4 py-14">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Store className="h-3.5 w-3.5" aria-hidden /> Pharmacy नेटवर्क
        </p>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl">
          Verified pharmacies का नेटवर्क — मरीज़ के पास, pharmacy के साथ
        </h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground md:text-lg">
          Swasth पर सिर्फ़ licence-verified pharmacies होती हैं। मरीज़ को भरोसा मिलता है कि दवा असली pharmacy से
          आ रही है, और pharmacy को वे मरीज़ मिलते हैं जो दवा खोजते हुए दुकान तक पहुँच नहीं पाते।
        </p>
        <div className="mt-7">
          <CtaRow
            primary={{ href: '/pharmacy-register', label: 'अपनी pharmacy register करें' }}
            secondary={{ href: '/app/pharmacies', label: 'आस-पास की pharmacies देखें' }}
          />
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">Pharmacy के लिए क्या मिलता है</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {PHARMACY_BENEFITS.map((benefit) => (
            <article key={benefit.title} className="rounded-xl border border-border/60 p-6">
              <benefit.icon className="h-7 w-7 text-primary" aria-hidden />
              <h3 className="mt-3 text-lg font-semibold">{benefit.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{benefit.text}</p>
            </article>
          ))}
        </div>

        <div className="mt-8 flex items-start gap-3 rounded-xl border border-border/60 bg-muted/30 p-6">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
          <div className="text-sm leading-relaxed">
            <h2 className="text-base font-semibold">Verification क्यों ज़रूरी है</h2>
            <p className="mt-1.5 text-muted-foreground">
              दवा कोई आम सामान नहीं है। इसलिए हर pharmacy का licence verify होता है, और prescription वाली दवा
              pharmacist की जाँच के बाद ही दी जाती है। इससे मरीज़ सुरक्षित रहता है और सही pharmacy की साख बनती
              है।
            </p>
          </div>
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">आम सवाल</h2>
        <div className="mt-6 max-w-3xl">
          <FaqList items={FAQS} />
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          दवा खोज रहे हैं?{' '}
          <Link href="/medicines" className="font-medium text-primary hover:underline">
            दवा खोज कैसे काम करती है, देखें
          </Link>
        </p>
      </section>
    </PublicShell>
  )
}
