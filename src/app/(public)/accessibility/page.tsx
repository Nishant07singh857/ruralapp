import Link from 'next/link'
import { Accessibility } from 'lucide-react'
import { PublicShell, publicMetadata } from '../_components'

export const metadata = publicMetadata({
  title: 'Accessibility Statement — सुगम्यता विवरण',
  description:
    'Swasth accessibility statement: we target WCAG 2.2 Level AA, what we have implemented, known limitations, and how to report an accessibility problem.',
  path: '/accessibility',
})

// Honest statement (partition E): target AA, implemented measures listed
// only where they exist in code, NO certification claim — external audit
// is pending. Keep this page in sync with docs/DESIGN_SYSTEM.md and the
// in-app statement at /legal/accessibility.
export default function AccessibilityPage() {
  return (
    <PublicShell>
      <section className="mx-auto max-w-3xl px-4 py-14">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Accessibility className="h-3.5 w-3.5" aria-hidden /> सुगम्यता / Accessibility
        </p>
        <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight md:text-4xl">
          Accessibility Statement
        </h1>
        <p className="mt-4 leading-relaxed text-muted-foreground">
          Swasth गाँव और छोटे शहरों के सभी उपयोगकर्ताओं के लिए है — जिनमें दिव्यांग
          उपयोगकर्ता, बुज़ुर्ग और कम रोशनी में phone इस्तेमाल करने वाले लोग शामिल
          हैं। हम <strong className="text-foreground">WCAG 2.2 Level AA</strong> को
          अपना लक्ष्य मानते हैं।
        </p>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          <strong className="text-foreground">ईमानदार स्थिति:</strong> यह लक्ष्य है,
          प्रमाणपत्र नहीं। किसी बाहरी संस्था से accessibility audit या certification
          अभी नहीं हुआ है — वह लंबित (pending) है। इसलिए हम यह दावा नहीं करते कि
          हर page पूरी तरह AA-conformant है।
        </p>

        <h2 className="mt-10 text-xl font-semibold">जो पहले से लागू है / What is implemented</h2>
        <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
          <li>Keyboard navigation: हर page पर &ldquo;मुख्य सामग्री पर जाएँ&rdquo; skip link और साफ़ दिखने वाला focus indicator।</li>
          <li>Screen-reader labels: icon-only buttons और form fields पर labels; page की भाषा (हिंदी/English आदि) screen reader को सही बताई जाती है।</li>
          <li>Colour contrast: मुख्य text और button रंग WCAG AA अनुपात (कम से कम 4.5:1) पर जाँचे गए हैं; जानकारी केवल रंग से नहीं दी जाती।</li>
          <li>बड़े touch target: मरीज़ के मुख्य actions कम से कम 48px ऊँचे हैं; बड़ा-text mode उपलब्ध है।</li>
          <li>Reduced motion: phone/computer पर &ldquo;reduce motion&rdquo; चालू हो तो animation बंद हो जाती है।</li>
          <li>भाषाएँ: हिंदी पहले, साथ में English और अन्य भारतीय भाषाएँ (कुछ भाषाएँ अभी beta हैं)।</li>
        </ul>

        <h2 className="mt-10 text-xl font-semibold">ज्ञात सीमाएँ / Known limitations</h2>
        <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
          <li>बाहरी accessibility audit और असली assistive-technology (screen reader) testing अभी बाकी है।</li>
          <li>कुछ पुराने screens में छोटे touch target या बिना label वाले field रह सकते हैं — मिलते ही ठीक किए जाते हैं।</li>
          <li>Prescription की photo से दवा पढ़ने (OCR) जैसी सुविधाएँ पूरी तरह screen-reader friendly नहीं हो सकतीं; manual entry का विकल्प हमेशा है।</li>
          <li>मराठी, बांग्ला और तमिल अनुवाद अभी beta हैं — कुछ text हिंदी/English में दिख सकता है।</li>
        </ul>

        <h2 className="mt-10 text-xl font-semibold">समस्या बताएँ / Report a problem</h2>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          अगर कोई page या सुविधा आपके लिए इस्तेमाल करना मुश्किल है, तो हमें बताइए —
          कौन-सा page, कौन-सा phone/browser, और क्या दिक्कत आई। हम जवाब देने और
          विकल्प देने की कोशिश करेंगे।
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
          <li>
            Email:{' '}
            <a href="mailto:legal@swasth.in" className="font-medium text-primary underline-offset-4 hover:underline">
              legal@swasth.in
            </a>{' '}
            (विषय में &ldquo;Accessibility&rdquo; लिखें)
          </li>
          <li>
            App के अंदर Support section से भी लिख सकते हैं —{' '}
            <Link href="/help" className="font-medium text-primary underline-offset-4 hover:underline">
              मदद page
            </Link>{' '}
            देखें।
          </li>
          <li>आपातकाल में 112 पर कॉल करें — Swasth आपातकालीन सेवा नहीं है।</li>
        </ul>

        <p className="mt-10 text-sm text-muted-foreground">
          यह विवरण आख़िरी बार दिसंबर 2026 में अपडेट किया गया। App के अंदर का
          विवरण{' '}
          <Link href="/legal/accessibility" className="font-medium text-primary underline-offset-4 hover:underline">
            /legal/accessibility
          </Link>{' '}
          पर भी उपलब्ध है।
        </p>
      </section>
    </PublicShell>
  )
}
