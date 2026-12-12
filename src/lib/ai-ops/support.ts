// Support agent: template + retrieval answers from real order state, in
// the picker languages (en/hi/mr/bn/ta). No vendor LLM needed. Anything
// medical, emergency, low-confidence, or unanswered escalates to a human
// with minimised context. It never diagnoses/prescribes and never invents
// order data — without a retrieved order it says so and escalates/offers
// the orders page.
import { makeDraft, normalizeAiOpsLang, type AiOpsDraft, type AiOpsLang } from './core'

export interface SupportOrderState {
  orderCode: string
  status: string
  totalPaise?: number | bigint | null
  pharmacyName?: string | null
  fulfilmentType?: string | null
  deliveryStatus?: string | null
  etaMinutes?: number | null
  paymentStatus?: string | null
  items?: Array<{ medicineName: string; quantity: number }>
}

export type SupportIntent =
  | 'emergency' | 'medical-advice' | 'order-status' | 'delivery-eta'
  | 'payment-refund' | 'prescription-upload' | 'find-medicine' | 'unknown'

const KEYWORDS: Array<[SupportIntent, string[]]> = [
  ['emergency', ['chest pain', 'breathing', 'unconscious', 'severe bleeding', 'heart attack', 'seene me dard', 'saans', 'behosh', 'khoon beh', '112', 'emergency']],
  ['medical-advice', ['which medicine', 'what medicine', 'dose', 'dosage', 'diagnose', 'symptom', 'kaun si dawa', 'dawa batao', 'kitni goli', 'bimari', 'bukhar hai kya lu', 'treatment for']],
  ['order-status', ['where is my order', 'order status', 'mera order', 'order kahan', 'order kab', 'track', 'status kya']],
  ['delivery-eta', ['when will it arrive', 'delivery time', 'kab aayega', 'kab ayega', 'eta', 'kitni der']],
  ['payment-refund', ['refund', 'payment', 'paisa wapas', 'paise wapas', 'charged', 'upi fail', 'cod']],
  ['prescription-upload', ['upload prescription', 'prescription upload', 'parchi', 'prescription kaise', 'rx upload']],
  ['find-medicine', ['find medicine', 'medicine available', 'dawa milegi', 'dawa chahiye', 'stock hai']],
]

export function classifySupportIntent(question: string): { intent: SupportIntent; matched: string[] } {
  const q = ` ${question.toLowerCase()} `
  for (const [intent, words] of KEYWORDS) {
    const matched = words.filter((w) => q.includes(w))
    if (matched.length) return { intent, matched }
  }
  return { intent: 'unknown', matched: [] }
}

const STATUS_T: Record<AiOpsLang, Record<string, string>> = {
  en: { REQUESTED: 'received, waiting for pharmacy response', CONFIRMED: 'confirmed by pharmacy', PREPARING: 'being prepared', READY_FOR_PICKUP: 'ready for pickup', OUT_FOR_DELIVERY: 'out for delivery', DELIVERED: 'delivered', CANCELLED: 'cancelled', REJECTED: 'rejected by pharmacy', PRESCRIPTION_VERIFICATION: 'prescription verification pending with pharmacist', PHARMACY_RESPONDED: 'pharmacy has responded' },
  hi: { REQUESTED: 'mil gaya hai, pharmacy ke jawab ka intezaar hai', CONFIRMED: 'pharmacy ne confirm kar diya hai', PREPARING: 'taiyaar ho raha hai', READY_FOR_PICKUP: 'pickup ke liye taiyaar hai', OUT_FOR_DELIVERY: 'delivery ke liye nikal gaya hai', DELIVERED: 'deliver ho gaya hai', CANCELLED: 'cancel ho gaya hai', REJECTED: 'pharmacy ne reject kar diya hai', PRESCRIPTION_VERIFICATION: 'pharmacist prescription verify kar raha hai', PHARMACY_RESPONDED: 'pharmacy ne jawab diya hai' },
  mr: { REQUESTED: 'milala aahe, pharmacy chya uttarachi vaat pahat aahe', CONFIRMED: 'pharmacy ne confirm kela aahe', PREPARING: 'tayar hot aahe', READY_FOR_PICKUP: 'pickup sathi tayar aahe', OUT_FOR_DELIVERY: 'delivery sathi nighala aahe', DELIVERED: 'deliver zala aahe', CANCELLED: 'cancel zala aahe', REJECTED: 'pharmacy ne reject kela aahe', PRESCRIPTION_VERIFICATION: 'pharmacist prescription verify karat aahe', PHARMACY_RESPONDED: 'pharmacy ne uttar dila aahe' },
  bn: { REQUESTED: 'pawa geche, pharmacy-r uttorer opekkha', CONFIRMED: 'pharmacy confirm koreche', PREPARING: 'toiri hochhe', READY_FOR_PICKUP: 'pickup er jonno prostut', OUT_FOR_DELIVERY: 'delivery-r jonno beriyeche', DELIVERED: 'deliver hoye geche', CANCELLED: 'cancel hoye geche', REJECTED: 'pharmacy reject koreche', PRESCRIPTION_VERIFICATION: 'pharmacist prescription verify korchen', PHARMACY_RESPONDED: 'pharmacy uttor diyeche' },
  ta: { REQUESTED: 'kidaithulladhu, pharmacy badhilukkaaga kaathirukkiradhu', CONFIRMED: 'pharmacy urudhi seidhu ulladhu', PREPARING: 'thayaragiradhu', READY_FOR_PICKUP: 'pickup-kku thayar', OUT_FOR_DELIVERY: 'delivery-kku purappattulladhu', DELIVERED: 'deliver aagivittadhu', CANCELLED: 'cancel aagivittadhu', REJECTED: 'pharmacy nirakarithulladhu', PRESCRIPTION_VERIFICATION: 'pharmacist prescription sari paarkkirar', PHARMACY_RESPONDED: 'pharmacy badhil alithulladhu' },
}

const T: Record<AiOpsLang, Record<string, string>> = {
  en: {
    emergency: 'This sounds like an emergency. Please call 112 now and go to the nearest hospital. I am also escalating this to our human support team.',
    medical: 'I cannot diagnose or suggest medicines/doses. Please consult a doctor — you can book one in the app — or ask a pharmacist. I can escalate this to human support.',
    order: 'Your order {code} is {status}.',
    eta: 'Estimated arrival: about {eta} minutes.',
    noOrder: 'I could not find order details for your account. Please check My Orders, or I can escalate to human support with your question.',
    refund: 'For payment/refund: refunds go back to the original payment method after the order is cancelled/refunded by the pharmacy/platform. Share your order code and I will escalate to human support to check the exact status.',
    rx: 'To upload a prescription: open Prescriptions in the app, tap upload, and add a clear photo. A pharmacist verifies it before any Schedule H/H1 medicine is dispensed.',
    find: 'Use Find Medicine in the app to see nearby pharmacies with live stock and price. Prescription medicines need a verified prescription.',
    unknown: 'I could not answer that confidently. I am escalating to human support with your question so they can help.',
    items: 'Items: {items}.',
  },
  hi: {
    emergency: 'Yeh emergency lagti hai. Turant 112 par call karein aur sabse paas ke hospital jayein. Main isse human support team ko bhi bhej raha hoon.',
    medical: 'Main diagnosis ya dawa/dose nahi bata sakta. Kripya doctor se salaah lein — app me doctor book kar sakte hain — ya pharmacist se poochhein. Main human support ko bhej sakta hoon.',
    order: 'Aapka order {code} {status}.',
    eta: 'Lagbhag {eta} minute me pahunchega.',
    noOrder: 'Mujhe aapke account ka order detail nahi mila. My Orders dekhein, ya main aapka sawaal human support ko bhej deta hoon.',
    refund: 'Payment/refund ke liye: order cancel/refund hone par paisa usi payment method me wapas jata hai. Apna order code batayein, main exact status check karne ke liye human support ko bhej dunga.',
    rx: 'Prescription upload karne ke liye: app me Prescriptions kholein, upload dabayein, saaf photo lagayein. Schedule H/H1 dawa se pehle pharmacist verify karta hai.',
    find: 'App me Find Medicine se paas ki pharmacies ka live stock aur price dekhein. Prescription dawa ke liye verified prescription zaroori hai.',
    unknown: 'Main iska pakka jawab nahi de paya. Aapka sawaal human support ko bhej raha hoon, woh madad karenge.',
    items: 'Items: {items}.',
  },
  mr: {
    emergency: 'Hi emergency vatate. Tabadtob 112 var call kara ani jawalchya hospital madhe ja. Mi he human support team la hi pathavat aahe.',
    medical: 'Mi diagnosis kinva aushadh/dose sangu shakat nahi. Krupaya doctor cha salla ghya — app madhe doctor book karu shakta — kinva pharmacist la vichara.',
    order: 'Tumcha order {code} {status}.',
    eta: 'Sumare {eta} minitant pohochel.',
    noOrder: 'Mala tumchya account cha order detail sapadla nahi. My Orders paha, kinva mi tumcha prashna human support la pathavto.',
    refund: 'Payment/refund sathi: order cancel/refund zalyavar paise tyach payment method madhe parat yetat. Order code sanga, mi human support la pathavto.',
    rx: 'Prescription upload karnyasathi: app madhe Prescriptions ughda, upload daba, spasht photo lava. Schedule H/H1 aushadhaadhi pharmacist verify karto.',
    find: 'App madhe Find Medicine madhun jawalchya pharmacy cha live stock ani kimmat paha. Prescription aushadhasathi verified prescription garjeche aahe.',
    unknown: 'Mi yache nakki uttar deu shaklo nahi. Tumcha prashna human support la pathavat aahe.',
    items: 'Items: {items}.',
  },
  bn: {
    emergency: 'Eta emergency mone hochhe. Turonto 112 te call korun ebong kachher hospital e jan. Ami eta human support team keo pathachhi.',
    medical: 'Ami diagnosis ba oshudh/dose bolte pari na. Doya kore doctor er poramorsho nin — app e doctor book korte paren — ba pharmacist ke jiggesh korun.',
    order: 'Apnar order {code} {status}.',
    eta: 'Pray {eta} minute e pouchhabe.',
    noOrder: 'Ami apnar account er order detail pelam na. My Orders dekhun, ba ami apnar proshno human support ke pathiye dichhi.',
    refund: 'Payment/refund er jonno: order cancel/refund hole taka eki payment method e fire jay. Order code bolun, ami human support ke pathiye debo.',
    rx: 'Prescription upload korte: app e Prescriptions khulun, upload chap din, porishkar chhobi din. Schedule H/H1 oshudher age pharmacist verify koren.',
    find: 'App e Find Medicine theke kachher pharmacy-r live stock o dam dekhun. Prescription oshudher jonno verified prescription dorkar.',
    unknown: 'Ami etar nischit uttor dite parlam na. Apnar proshno human support ke pathachhi.',
    items: 'Items: {items}.',
  },
  ta: {
    emergency: 'Idhu emergency pola therigiradhu. Udane 112-ai azhaithu arugil ulla hospital-kku sellungal. Naan idhai human support team-kkum anupugiren.',
    medical: 'Ennal diagnosis alladhu marundhu/dose solla mudiyaadhu. Dayavu seidhu doctor-idam aalosanai perungal — app-il doctor book seiyalaam — alladhu pharmacist-idam kelungal.',
    order: 'Ungal order {code} {status}.',
    eta: 'Sumar {eta} nimidangalil vandhu serum.',
    noOrder: 'Ungal account order vivaram enakku kidaikkavillai. My Orders paarungal, alladhu ungal kelviyai human support-kku anupugiren.',
    refund: 'Payment/refund: order cancel/refund aanal panam adhe payment method-kku thirumbum. Order code sollungal, human support-kku anupugiren.',
    rx: 'Prescription upload seiya: app-il Prescriptions thirandhu, upload azhuthi, thelivaana photo serungal. Schedule H/H1 marundhukku mun pharmacist verify seivaar.',
    find: 'App-il Find Medicine moolam arugil ulla pharmacy live stock matrum vilai paarungal. Prescription marundhukku verified prescription thevai.',
    unknown: 'Ennal idharkku urudhiaya badhil thara mudiyavillai. Ungal kelviyai human support-kku anupugiren.',
    items: 'Items: {items}.',
  },
}

export interface SupportAnswerData {
  intent: SupportIntent
  language: AiOpsLang
  answer: string
  escalate: boolean
  escalation: null | { category: string; priority: 'URGENT' | 'HIGH' | 'NORMAL'; subject: string; contextSummary: string }
  orderCode: string | null
}

export function supportAnswer(
  input: { question: string; language?: string; order?: SupportOrderState | null },
  now = new Date(),
): AiOpsDraft<SupportAnswerData> {
  const lang = normalizeAiOpsLang(input.language)
  const t = T[lang]
  const { intent, matched } = classifySupportIntent(input.question ?? '')
  const order = input.order ?? null
  let answer: string
  let escalate = false
  let confidence: number
  let category = 'ORDER'
  let priority: 'URGENT' | 'HIGH' | 'NORMAL' = 'NORMAL'

  switch (intent) {
    case 'emergency':
      answer = t.emergency; escalate = true; confidence = 0.95; category = 'ACCOUNT'; priority = 'URGENT'; break
    case 'medical-advice':
      answer = t.medical; escalate = true; confidence = 0.9; category = 'DOCTOR'; priority = 'HIGH'; break
    case 'order-status':
    case 'delivery-eta':
      if (order) {
        const statusText = STATUS_T[lang][order.status] ?? order.status
        answer = t.order.replace('{code}', order.orderCode).replace('{status}', statusText)
        if (order.items?.length) answer += ' ' + t.items.replace('{items}', order.items.map((i) => `${i.medicineName} ×${i.quantity}`).join(', '))
        if (order.etaMinutes != null) answer += ' ' + t.eta.replace('{eta}', String(order.etaMinutes))
        confidence = 0.92
      } else {
        answer = t.noOrder; escalate = true; confidence = 0.45
      }
      break
    case 'payment-refund':
      answer = t.refund; escalate = true; confidence = 0.7; category = 'PAYMENT'; break
    case 'prescription-upload':
      answer = t.rx; confidence = 0.88; category = 'PRESCRIPTION'; break
    case 'find-medicine':
      answer = t.find; confidence = 0.82; category = 'PHARMACY'; break
    default:
      answer = t.unknown; escalate = true; confidence = 0.35
  }

  return makeDraft<SupportAnswerData>({
    kind: 'support.answer',
    confidence,
    resourceId: order?.orderCode ?? null,
    sources: [`intent:${intent}`, order ? 'retrieved-order-state' : 'no-order-retrieved', `language:${lang}`],
    warnings: escalate ? ['Escalate to human support with context (decision endpoint creates the ticket).'] : [],
    now,
    data: {
      intent,
      language: lang,
      answer,
      escalate,
      escalation: escalate
        ? {
            category,
            priority,
            subject: `AI support escalation (${intent})${order ? ` — order ${order.orderCode}` : ''}`,
            // Minimised: intent + order code/status only, not free-text PHI.
            contextSummary: `intent=${intent}; matchedKeywords=${matched.length}; order=${order?.orderCode ?? 'none'}; orderStatus=${order?.status ?? 'none'}; lang=${lang}; questionLength=${(input.question ?? '').length}`,
          }
        : null,
      orderCode: order?.orderCode ?? null,
    },
  })
}
