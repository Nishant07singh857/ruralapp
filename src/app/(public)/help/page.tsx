import Link from 'next/link'
import { LifeBuoy, Phone } from 'lucide-react'
import { CtaRow, FaqList, JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'

export const metadata = publicMetadata({
  title: 'मदद — Login, Order, Request और Refund के सवाल',
  description:
    'Swasth मदद: OTP login, दवा request, order की स्थिति, prescription upload, pharmacy registration और refund से जुड़े आम सवालों के जवाब हिंदी में।',
  path: '/help',
})

const FAQS: FaqItem[] = [
  {
    q: 'Login कैसे करूँ? Password याद नहीं है।',
    a: 'मरीज़ों के लिए login mobile number पर OTP से होता है — password की ज़रूरत नहीं। Login पेज पर अपना mobile number डालिए, आया हुआ OTP भरिए, बस। Email से login करने वालों के लिए "password भूल गए" का विकल्प भी login पेज पर है।',
  },
  {
    q: 'OTP नहीं आ रहा, क्या करूँ?',
    a: 'पहले देखें कि mobile number सही डाला है और phone में network है। कुछ देर रुककर दोबारा OTP माँगिए। फिर भी न आए तो कुछ समय बाद कोशिश करें — बार-बार OTP माँगने पर सुरक्षा के लिए कुछ देर रोक लग सकती है।',
  },
  {
    q: 'मेरी दवा request का क्या हुआ?',
    a: 'Login करके "मेरी requests" में अपनी request की स्थिति देख सकते हैं। जब कोई pharmacy जवाब देती है तो कीमत और pickup/delivery विकल्प वहीं दिखता है। जवाब न आए तो request खुली रहती है — आप नई request भी भेज सकते हैं।',
  },
  {
    q: 'Order की स्थिति कहाँ दिखेगी?',
    a: '"मेरे orders" में हर order की स्थिति दिखती है — pharmacy ने स्वीकार किया, दवा तैयार है, pickup/delivery की जानकारी, सब वहीं। Order खोलकर पूरी जानकारी देख सकते हैं।',
  },
  {
    q: 'Prescription upload किया, फिर भी दवा क्यों नहीं मिली?',
    a: 'Pharmacist prescription जाँचता है। अगर prescription पुराना, अस्पष्ट या दवा से मेल नहीं खाता, तो pharmacist दवा नहीं दे सकता — यह कानून और आपकी सुरक्षा दोनों के लिए है। ऐसे में doctor से नया, साफ़ prescription लेकर दोबारा upload कीजिए।',
  },
  {
    q: 'Refund कैसे मिलेगा?',
    a: 'Refund के नियम Refund Policy में दिए हैं। अपने order से जुड़ी समस्या के लिए app के Support में जाकर जानकारी दीजिए, ताकि आपकी बात सही order के साथ जुड़कर टीम तक पहुँचे।',
  },
  {
    q: 'मेरी pharmacy register नहीं हो रही।',
    a: 'Register पेज पर pharmacy की जानकारी और licence details सही-सही भरिए। Licence verification में समय लग सकता है — verification पूरा होने तक dashboard नहीं खुलेगा। जानकारी गलत भरी हो तो दोबारा सही जानकारी के साथ कोशिश कीजिए।',
  },
  {
    q: 'App में भाषा कैसे बदलूँ?',
    a: 'App के ऊपर भाषा बदलने का विकल्प है — हिंदी और English समेत उपलब्ध भाषाओं में से चुन सकते हैं। आपकी पसंद याद रखी जाती है।',
  },
  {
    q: 'मेरी जानकारी सुरक्षित है?',
    a: 'आपके health records आपके नियंत्रण में रहते हैं। Privacy Policy में साफ़ लिखा है कि कौन-सी जानकारी क्यों ली जाती है। किसी के साथ जानकारी साझा करने के लिए app में consent का विकल्प दिया गया है।',
  },
]

export default function PublicHelpPage() {
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <section className="mx-auto max-w-6xl px-4 py-14">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <LifeBuoy className="h-3.5 w-3.5" aria-hidden /> मदद
        </p>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl">
          मदद चाहिए? पहले यहाँ देखिए
        </h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground md:text-lg">
          Login, दवा request, order, prescription और pharmacy registration — आम सवालों के जवाब नीचे हैं। जवाब न
          मिले तो app के Support में अपनी बात लिखिए; वहाँ आपका order/request अपने-आप जुड़ जाता है, जिससे मदद
          जल्दी मिलती है।
        </p>
        <div className="mt-7">
          <CtaRow
            primary={{ href: '/app/support', label: 'App में Support खोलें' }}
            secondary={{ href: '/login', label: 'Login करें' }}
          />
        </div>

        <div className="mt-10 flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm leading-relaxed text-destructive dark:border-destructive/40 dark:bg-destructive/10 dark:text-destructive">
          <Phone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>
            <strong>आपातकाल में app का इंतज़ार न करें।</strong> तुरंत{' '}
            <a href="tel:112" className="font-semibold underline">112</a> पर कॉल करें या नज़दीकी अस्पताल जाएँ।
            Swasth दवा खोज, appointment और lab booking की सेवा है — आपातकालीन सेवा नहीं।
          </p>
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">आम सवाल-जवाब</h2>
        <div className="mt-6 max-w-3xl">
          <FaqList items={FAQS} />
        </div>

        <div className="mt-10 grid gap-4 text-sm sm:grid-cols-3">
          <Link href="/medicines" className="rounded-xl border border-border/60 p-5 hover:bg-muted/40">
            <span className="font-semibold">दवा खोज</span>
            <span className="mt-1 block text-muted-foreground">Stock, request और prescription के नियम</span>
          </Link>
          <Link href="/pharmacies" className="rounded-xl border border-border/60 p-5 hover:bg-muted/40">
            <span className="font-semibold">Pharmacy नेटवर्क</span>
            <span className="mt-1 block text-muted-foreground">Pharmacy register और verification</span>
          </Link>
          <Link href="/doctors" className="rounded-xl border border-border/60 p-5 hover:bg-muted/40">
            <span className="font-semibold">Doctor और lab</span>
            <span className="mt-1 block text-muted-foreground">Appointment, prescription और test booking</span>
          </Link>
        </div>
      </section>
    </PublicShell>
  )
}
