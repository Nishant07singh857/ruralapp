import Link from 'next/link'
import { BellRing, FileUp, Mic, Pill, Search, ShieldCheck } from 'lucide-react'
import { CtaRow, FaqList, JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'

export const metadata = publicMetadata({
  title: 'दवा खोजें — Stock, कीमत और Pharmacy Request',
  description:
    'Swasth पर brand, generic या salt से दवा खोजें, आस-पास की verified pharmacies में stock देखें, और stock न हो तो request भेजकर उपलब्धता व कीमत जानें। Prescription वाली दवा pharmacist verification के बाद ही।',
  path: '/medicines',
})

const FAQS: FaqItem[] = [
  {
    q: 'दवा किस नाम से खोजूँ — brand या generic?',
    a: 'दोनों से खोज सकते हैं। Brand नाम, generic नाम या salt — जो भी prescription या पुरानी पर्ची पर लिखा हो, वही लिखिए। सही दवा की पुष्टि हमेशा pharmacist करता है, इसलिए नाम थोड़ा अलग हो तो भी request भेज दीजिए।',
  },
  {
    q: 'किसी pharmacy के पास stock नहीं दिख रहा, अब क्या करूँ?',
    a: 'दवा request भेजिए। Request नेटवर्क की verified pharmacies तक जाती है। जिसके पास दवा उपलब्ध होती है वह कीमत और pickup/delivery विकल्प के साथ जवाब देती है, फिर आप चुनकर order कर सकते हैं।',
  },
  {
    q: 'Prescription कैसे भेजूँ?',
    a: 'Login के बाद app में prescription की photo upload कर सकते हैं। Pharmacist उसे पढ़कर जाँचता है — दवा, मात्रा और वैधता सही होने पर ही prescription वाली दवा दी जाती है।',
  },
  {
    q: 'कीमत पहले से पता चलेगी?',
    a: 'हाँ। Order पक्का करने से पहले pharmacy की बताई कीमत और delivery/pickup विकल्प साफ़ दिखता है। कीमत pharmacy तय करती है, इसलिए अलग-अलग pharmacies की कीमत अलग हो सकती है।',
  },
  {
    q: 'क्या मैं बोलकर भी दवा मँगा सकता हूँ?',
    a: 'App में voice order की सुविधा है — दवा का नाम बोलिए, app उसे समझकर खोज में मदद करता है। यह उन लोगों के लिए है जिन्हें typing में दिक्कत होती है। अंतिम पुष्टि हमेशा pharmacist ही करता है।',
  },
]

const FEATURES = [
  {
    icon: Search,
    title: 'नाम से खोजें',
    text: 'Brand, generic या salt — prescription पर जो लिखा है, उसी से आस-पास की pharmacies में stock देखिए।',
  },
  {
    icon: BellRing,
    title: 'Stock न हो तो request',
    text: 'एक request नेटवर्क की verified pharmacies तक जाती है। उपलब्धता और कीमत के जवाब आने पर आप चुनते हैं।',
  },
  {
    icon: FileUp,
    title: 'Prescription upload',
    text: 'पर्ची की photo upload कीजिए। Pharmacist जाँचकर ही prescription वाली दवा देता है।',
  },
  {
    icon: Mic,
    title: 'बोलकर order',
    text: 'Typing मुश्किल हो तो दवा का नाम बोलिए — voice order खोज में मदद करता है।',
  },
]

export default function PublicMedicinesPage() {
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <section className="mx-auto max-w-6xl px-4 py-14">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Pill className="h-3.5 w-3.5" aria-hidden /> दवा खोज
        </p>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl">
          आपकी दवा कहाँ मिलेगी — पहले खोजिए, फिर जाइए
        </h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground md:text-lg">
          गाँव में दवा के लिए दुकान-दुकान घूमना आम बात है। Swasth पर पहले app में खोजिए कि आस-पास की किस
          verified pharmacy के पास आपकी दवा है। कहीं stock न दिखे तो request भेजिए — pharmacies खुद जवाब देंगी।
        </p>
        <div className="mt-7">
          <CtaRow
            primary={{ href: '/app/medicines', label: 'अभी दवा खोजें' }}
            secondary={{ href: '/app/requests/new', label: 'दवा request भेजें' }}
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

        <div className="mt-8 flex items-start gap-3 rounded-xl border border-border/60 bg-muted/30 p-6">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
          <div className="text-sm leading-relaxed">
            <h2 className="text-base font-semibold">Prescription के नियम, साफ़ शब्दों में</h2>
            <p className="mt-1.5 text-muted-foreground">
              जिन दवाओं के लिए कानूनन prescription ज़रूरी है, वे बिना valid prescription के नहीं मिलतीं — app पर
              भी नहीं। Pharmacist prescription जाँचता है, तभी दवा दी जाती है। अगर prescription पुराना या अस्पष्ट
              है तो pharmacist आपसे संपर्क कर सकता है या doctor से नया prescription लेने को कह सकता है। यह आपकी
              सुरक्षा के लिए है।
            </p>
          </div>
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">आम सवाल</h2>
        <div className="mt-6 max-w-3xl">
          <FaqList items={FAQS} />
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          Pharmacy चलाते हैं?{' '}
          <Link href="/pharmacies" className="font-medium text-primary hover:underline">
            नेटवर्क से जुड़ने के बारे में जानें
          </Link>
        </p>
      </section>
    </PublicShell>
  )
}
