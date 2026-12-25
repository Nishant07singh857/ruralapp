// Pure voice-intent parser (no I/O, no logging of transcripts — PHI stays
// on-device until the patient explicitly confirms a request).
//
// Keyword sets: Hindi, Marathi, Bengali, Tamil, Telugu + Hinglish (roman).
// Marathi/Bengali/Tamil cover the basics (confirm/cancel, medicine/lab/
// doctor asks, symptoms, emergency red flags, numbers, back/read-aloud,
// profile/records navigation) — keyword matching, not fluency: phrasing
// outside these sets falls to clarification, and a native-speaker review
// is still owed before claiming more (audit D-6/P2). Kannada/Malayalam/
// Gujarati/Punjabi/Odia/Assamese/Urdu remain STT-only.
// Safety rule: a symptom alone ("bukhar hai") NEVER becomes a medicine
// recommendation. It returns intent 'symptom' so the UI routes to a
// pharmacist/doctor consult with generic request wording. An explicit
// generic ask ("bukhar ki dawai chahiye") is a medicine *request* whose
// wording is passed through verbatim for a pharmacist to judge — the app
// does not diagnose or prescribe. Schedule H/H1/X gating is server-side;
// nothing here promises availability.
//
// Emergency rule (overrides everything except an explicit negation):
// red-flag phrases (chest pain, breathlessness, unconscious, heavy
// bleeding, fits, suicidal thoughts, ...) return intent 'emergency' so
// the UI speaks the 112 guidance and offers a one-tap call — never a
// medicine request, never a queue. See EMERGENCY below.

export type VoiceIntent =
  | 'medicine'
  | 'lab-test'
  | 'doctor'
  | 'refill'
  | 'navigate'
  | 'confirm'
  | 'cancel'
  | 'read-aloud'
  | 'symptom'
  | 'emergency'
  | 'back'
  | 'unknown'

export type NavTarget =
  | 'home' | 'orders' | 'cart' | 'prescriptions' | 'pharmacies'
  | 'doctors' | 'labs' | 'refills' | 'find-medicine' | 'request-list'
  | 'login' | 'help' | 'profile' | 'language' | 'appointments' | 'records'

export interface ParsedVoice {
  intent: VoiceIntent
  /** Extracted item (medicine / test name as spoken), when found. */
  item?: string
  quantity: number
  quantityExplicit: boolean
  target?: NavTarget
  language?: string
  /** 0..1 heuristic confidence. */
  confidence: number
  /** True when the UI should ask one clarifying question instead of acting. */
  needsClarification: boolean
  symptomOnly: boolean
}

const CONFIRM = [
  'haan', 'han', 'ha', 'yes', 'ok', 'okay', 'theek hai', 'thik hai', 'sahi hai',
  'kar do', 'kardo', 'bhej do', 'bhejdo', 'confirm', 'ji haan', 'ji',
  'हाँ', 'हां', 'ठीक है', 'सही है', 'कर दो', 'भेज दो', 'जी हाँ',
  'हो', 'होय', 'ठीक आहे', 'करा', 'पाठवा',
  'হ্যাঁ', 'ঠিক আছে', 'করুন', 'পাঠান',
  'ஆம்', 'சரி', 'செய்யுங்கள்', 'அனுப்புங்கள்',
  'అవును', 'సరే', 'చేయండి', 'పంపండి',
  // P2 mr/bn/ta basics
  'चालेल', 'बरं', 'नक्की', 'হুম', 'অবশ্যই', 'ஆமாம்', 'நிச்சயம்',
]
const CANCEL = [
  'nahi', 'nahin', 'no', 'cancel', 'ruk jao', 'ruko', 'band karo', 'mat karo',
  'nahi chahiye', 'rehne do',
  'नहीं', 'रुको', 'बंद करो', 'मत करो', 'नहीं चाहिए', 'रहने दो',
  'नाही', 'थांबा', 'बंद करा', 'नको',
  'না', 'থামুন', 'বন্ধ করুন', 'লাগবে না',
  'இல்லை', 'நிறுத்துங்கள்', 'வேண்டாம்',
  'కాదు', 'ఆపండి', 'వద్దు',
  'रद्द करा', 'रद्द', 'বাতিল করুন', 'বাতিল', 'ரத்து செய்யுங்கள்', 'ரத்து', 'நிறுத்து',
]
const READ_ALOUD = [
  'padh ke sunao', 'padhkar sunao', 'sunao', 'bol ke batao', 'read aloud', 'read it',
  'पढ़कर सुनाओ', 'पढ़ के सुनाओ', 'सुनाओ', 'बोलकर बताओ',
  'वाचून दाखवा', 'वाचून सांगा',
  'পড়ে শোনান', 'শোনান',
  'படித்து சொல்லுங்கள்', 'சொல்லுங்கள்',
  'చదివి వినిపించండి', 'వినిపించండి',
  'मोठ्याने वाचा', 'वाचा', 'জোরে পড়ুন', 'পড়ুন', 'சத்தமாக படியுங்கள்', 'படியுங்கள்',
]
const REFILL = [
  'refill', 'dobara dawai', 'phir se dawai', 'wahi dawai', 'purani dawai',
  'रिफिल', 'दोबारा दवाई', 'फिर से दवाई', 'वही दवाई',
  'पुन्हा औषध', 'तेच औषध',
  'আবার ওষুধ', 'একই ওষুধ',
  'மீண்டும் மருந்து', 'அதே மருந்து',
  'మళ్లీ మందు', 'అదే మందు',
  'औषध पुन्हा', 'আবার সেই ওষুধ', 'மீண்டும் அதே மருந்து',
]
const MEDICINE_WORDS = [
  'dawai', 'dava', 'medicine', 'tablet', 'goli', 'syrup', 'capsule', 'injection', 'ointment', 'cream', 'drops',
  'दवाई', 'दवा', 'गोली', 'टैबलेट', 'सिरप', 'कैप्सूल',
  'औषध', 'औषधे', 'गोळी', 'गोळ्या',
  'ওষুধ', 'ট্যাবলেট',
  'மருந்து', 'மாத்திரை',
  'మందు', 'మాత్ర', 'మాత్రలు',
  'औषधं', 'सिरप', 'कॅप्सूल', 'সিরাপ', 'ক্যাপসুল', 'বড়ি', 'சிரப்', 'காப்ஸ்யூல்', 'குளிகை',
]
const WANT_WORDS = [
  'chahiye', 'mangao', 'mangwao', 'bhejo', 'bhej do', 'order karo', 'order karna', 'le aao', 'la do', 'need', 'want', 'de do',
  'चाहिए', 'मंगाओ', 'मंगवाओ', 'भेजो', 'ऑर्डर करो', 'ले आओ', 'दे दो',
  'हवे', 'हवं', 'पाहिजे', 'मागवा', 'पाठवा', 'आणा',
  'চাই', 'লাগবে', 'পাঠান', 'আনুন', 'দিন',
  'வேண்டும்', 'அனுப்புங்கள்', 'கொண்டு வாருங்கள்', 'தாருங்கள்',
  'కావాలి', 'పంపండి', 'తీసుకురండి', 'ఇవ్వండి',
  'द्या', 'দরকার', 'এনে দিন', 'தேவை', 'கொடுங்கள்',
]
const LAB_WORDS = [
  'test karana', 'test karwana', 'test', 'lab', 'jaanch', 'blood test',
  'टेस्ट', 'जाँच', 'जांच', 'लैब', 'खून की जाँच',
  'तपासणी', 'चाचणी', 'रक्त तपासणी',
  'পরীক্ষা', 'রক্ত পরীক্ষা', 'ল্যাব',
  'பரிசோதனை', 'இரத்த பரிசோதனை',
  'పరీక్ష', 'రక్త పరీక్ష',
  'रक्त चाचणी', 'लॅब', 'রক্তের পরীক্ষা', 'টেস্ট', 'ஆய்வகம்', 'டெஸ்ட்',
]
const KNOWN_TESTS = [
  'sugar', 'hba1c', 'cbc', 'thyroid', 'tsh', 'dengue', 'malaria', 'widal', 'urine',
  'cholesterol', 'lipid', 'lft', 'kft', 'ecg', 'xray', 'x-ray', 'vitamin d', 'vitamin b12',
  'शुगर', 'थायरॉयड', 'डेंगू', 'मलेरिया',
  'সুগার', 'থাইরয়েড', 'ডেঙ্গু',
  'சர்க்கரை', 'தைராய்டு',
  'షుగర్', 'థైరాయిడ్',
  'शुगर', 'थायरॉईड', 'डेंग्यू', 'मलेरिया', 'ম্যালেরিয়া', 'டெங்கு', 'மலேரியா',
]
const DOCTOR_WORDS = [
  'doctor', 'appointment', 'consult', 'dikhana hai', 'doctor se baat',
  'डॉक्टर', 'अपॉइंटमेंट', 'डॉक्टर से बात', 'दिखाना है',
  'वैद्य', 'डॉक्टरकडे', 'तपासून घ्यायचे',
  'ডাক্তার', 'অ্যাপয়েন্টমেন্ট',
  'மருத்துவர்', 'டாக்டர்',
  'వైద్యుడు', 'డాక్టర్',
  'डॉक्टरांना दाखवायचे', 'डॉक्टर पाहिजे', 'ডাক্তার দেখাতে চাই', 'ডাক্তারের কাছে', 'மருத்துவரை', 'அப்பாயிண்ட்மெண்ட்',
]
const SYMPTOMS = [
  'bukhar', 'fever', 'sardi', 'khansi', 'khasi', 'dard', 'pet dard', 'sir dard', 'ulti',
  'dast', 'kamzori', 'chakkar', 'khujli', 'sujan', 'jalan', 'thakaan', 'badan dard',
  'बुखार', 'सर्दी', 'खांसी', 'दर्द', 'पेट दर्द', 'सिर दर्द', 'उल्टी', 'दस्त', 'कमज़ोरी', 'चक्कर', 'खुजली', 'सूजन', 'जलन',
  'ताप', 'सर्दी', 'खोकला', 'दुखणे', 'पोटदुखी', 'डोकेदुखी', 'उलटी', 'जुलाब', 'चक्कर',
  'জ্বর', 'সর্দি', 'কাশি', 'ব্যথা', 'পেট ব্যথা', 'মাথা ব্যথা', 'বমি', 'পাতলা পায়খানা',
  'காய்ச்சல்', 'சளி', 'இருமல்', 'வலி', 'வயிற்று வலி', 'தலைவலி', 'வாந்தி',
  'జ్వరం', 'జలుబు', 'దగ్గు', 'నొప్పి', 'కడుపు నొప్పి', 'తలనొప్పి', 'వాంతి',
  'पोट दुखते', 'डोके दुखते', 'थकवा', 'मळमळ', 'खाज', 'सूज',
  'মাথা ঘোরা', 'দুর্বলতা', 'চুলকানি', 'ফোলা', 'গা ব্যথা',
  'தலைசுற்றல்', 'சோர்வு', 'அரிப்பு', 'வீக்கம்', 'உடல் வலி',
]
// Red-flag emergency phrases. Deliberately phrase-level (not single
// ambiguous words) so "sir dard" stays a symptom while "seene me dard"
// escalates. UI must speak 112 guidance + one-tap call, nothing else.
const EMERGENCY = [
  'seene me dard', 'seene mein dard', 'chhati me dard', 'chest pain', 'heart attack', 'dil ka daura',
  'saans nahi aa rahi', 'saans nahi aa raha', 'saans phool', 'sans nahi', 'breathing problem', 'cannot breathe', 'can not breathe', 'dam ghut',
  'behosh', 'hosh nahi', 'unconscious', 'fainted', 'gir gaya behosh',
  'khoon beh raha', 'khoon ruk nahi', 'bahut khoon', 'heavy bleeding', 'bleeding not stopping',
  'mirgi', 'daura pad', 'fits aa', 'seizure', 'jhatke aa rahe',
  'khudkushi', 'suicide', 'marna chahta', 'marna chahti', 'jaan dena',
  'zeher kha', 'zeher pi', 'poison kha', 'snake bite', 'saanp ne kaata', 'saanp kaata',
  'lakwa', 'paralysis', 'muh tedha', 'bol nahi pa raha', 'bol nahi pa rahi',
  'emergency hai', 'ambulance bulao', 'ambulance chahiye', 'call ambulance',
  'सीने में दर्द', 'छाती में दर्द', 'दिल का दौरा', 'साँस नहीं आ रही', 'सांस नहीं आ रही', 'दम घुट',
  'बेहोश', 'होश नहीं', 'खून बह रहा', 'खून रुक नहीं', 'मिर्गी', 'दौरा पड़', 'खुदकुशी',
  'ज़हर खा', 'साँप ने काटा', 'सांप ने काटा', 'लकवा', 'एम्बुलेंस बुलाओ', 'एम्बुलेंस चाहिए',
  'छातीत दुखत', 'श्वास घेता येत नाही', 'बेशुद्ध', 'रक्तस्राव थांबत नाही', 'फिट्स',
  'বুকে ব্যথা', 'শ্বাস নিতে পারছি না', 'অজ্ঞান', 'রক্ত বন্ধ হচ্ছে না',
  'நெஞ்சு வலி', 'மூச்சு விட முடியவில்லை', 'மயக்கம்',
  'ఛాతీ నొప్పి', 'ఊపిరి ఆడటం లేదు', 'స్పృహ లేదు',
  // P2 mr/bn/ta red flags (phrase-level, same rule as above)
  'छातीत वेदना', 'हृदयविकाराचा झटका', 'दम लागला', 'रक्त थांबत नाही',
  'आत्महत्या', 'विष घेतले', 'साप चावला', 'पक्षाघात', 'अर्धांगवायू',
  'रुग्णवाहिका बोलवा', 'रुग्णवाहिका पाहिजे', 'फिट आली',
  'বুকে চাপ', 'হার্ট অ্যাটাক', 'দম বন্ধ', 'অজ্ঞান হয়ে গেছে', 'রক্ত পড়ছে',
  'আত্মহত্যা', 'বিষ খেয়েছে', 'সাপে কামড়েছে', 'প্যারালাইসিস',
  'অ্যাম্বুলেন্স ডাকুন', 'অ্যাম্বুলেন্স চাই', 'খিঁচুনি',
  'மாரடைப்பு', 'மூச்சு திணறல்', 'இரத்தம் நிற்கவில்லை', 'தற்கொலை',
  'விஷம் குடித்தார்', 'பாம்பு கடித்தது', 'பக்கவாதம்',
  'ஆம்புலன்ஸ் கூப்பிடுங்கள்', 'ஆம்புலன்ஸ் வேண்டும்', 'வலிப்பு',
]
// "seene me dard nahi hai" is a denial, not an emergency.
const EMERGENCY_NEGATED = [
  'nahi hai', 'nahin hai', 'nahi ho raha', 'no chest pain', 'no pain', 'not bleeding',
  'नहीं है', 'नहीं हो रहा', 'नाही', 'নেই', 'இல்லை', 'లేదు',
]
const BACK_WORDS = [
  'wapas jao', 'wapas', 'peeche jao', 'peechhe jao', 'back jao', 'go back', 'back',
  'वापस जाओ', 'वापस', 'पीछे जाओ', 'मागे जा', 'ফিরে যাও', 'பின்னால் போ', 'వెనక్కి వెళ్లు',
  'मागे', 'परत जा', 'পিছনে যাও', 'ফিরে যান', 'பின்னே போ', 'திரும்ப போ',
]
// Explicit refusal of a thing ("dawai nahi chahiye") must never become a
// request for that thing. Checked before medicine/lab/doctor routing.
const NEGATED_WANT = [
  'nahi chahiye', 'nahin chahiye', 'mat bhejo', 'mat mangao', 'nahi mangana',
  'नहीं चाहिए', 'मत भेजो', 'नको', 'লাগবে না', 'வேண்டாம்', 'వద్దు',
  'नको आहे', 'औषध नको', 'पाठवू नका', 'চাই না', 'পাঠাবেন না', 'அனுப்ப வேண்டாம்', 'மருந்து வேண்டாம்',
]
const KNOWN_MEDICINES = [
  'paracetamol', 'crocin', 'dolo', 'cetirizine', 'ors', 'digene', 'gelusil', 'vicks',
  'betadine', 'bandage', 'glucose', 'electral', 'pudin hara', 'eno', 'saridon', 'combiflam',
  'पैरासिटामोल', 'पॅरासिटामॉल', 'प্যারাসিটামল', 'பாராசிட்டமால்', 'పారాసిటమాల్',
]
const NAV: { target: NavTarget; words: string[] }[] = [
  { target: 'home', words: ['ghar', 'home', 'घर', 'होम', 'বাড়ি', 'வீடு', 'ఇల్లు'] },
  { target: 'orders', words: ['mera order', 'order kahan', 'my order', 'orders', 'मेरा ऑर्डर', 'ऑर्डर कहाँ', 'माझी ऑर्डर', 'আমার অর্ডার', 'என் ஆர்டர்', 'నా ఆర్డర్'] },
  { target: 'cart', words: ['cart', 'tokri', 'कार्ट', 'टोकरी', 'কার্ট', 'கார்ட்', 'కార్ట్'] },
  { target: 'prescriptions', words: ['parchi', 'prescription', 'पर्ची', 'प्रिस्क्रिप्शन', 'प्रिस्क्रिप्शन', 'প্রেসক্রিপশন', 'மருந்துச் சீட்டு', 'ప్రిస్క్రిప్షన్'] },
  { target: 'pharmacies', words: ['dukan', 'pharmacy', 'दुकान', 'फार्मेसी', 'औषध दुकान', 'ফার্মেসি', 'மருந்தகம்', 'ఫార్మసీ'] },
  { target: 'request-list', words: ['meri request', 'request kahan', 'मेरी रिक्वेस्ट', 'माझी विनंती', 'আমার অনুরোধ', 'என் கோரிக்கை'] },
  { target: 'find-medicine', words: ['dawai khojo', 'dawa khojo', 'dawai dhundo', 'medicine search', 'find medicine', 'search medicine', 'दवाई खोजो', 'दवा खोजो', 'औषध शोधा', 'ওষুধ খুঁজুন', 'மருந்து தேடு', 'మందు వెతుకు'] },
  { target: 'doctors', words: ['doctor kholo', 'doctor dikhao', 'doctor page', 'डॉक्टर खोलो', 'डॉक्टर दिखाओ'] },
  { target: 'labs', words: ['lab kholo', 'lab test kholo', 'test page', 'लैब खोलो'] },
  { target: 'orders', words: ['order kholo', 'order dikhao', 'orders kholo', 'ऑर्डर खोलो', 'ऑर्डर दिखाओ'] },
  { target: 'login', words: ['login', 'login karo', 'login kholo', 'sign in', 'लॉगिन', 'लॉगिन करो', 'লগইন', 'உள்நுழை', 'లాగిన్'] },
  { target: 'help', words: ['madad', 'help', 'sahayata', 'मदद', 'सहायता', 'मदत', 'সাহায্য', 'உதவி', 'సహాయం'] },
  { target: 'profile', words: ['profile', 'mera profile', 'प्रोफ़ाइल', 'मेरा प्रोफ़ाइल', 'माझे प्रोफाइल', 'प्रोफाइल', 'আমার প্রোফাইল', 'প্রোফাইল', 'என் சுயவிவரம்', 'புரொஃபைல்'] },
  { target: 'appointments', words: ['appointment kholo', 'meri appointment', 'अपॉइंटमेंट खोलो'] },
  { target: 'records', words: ['records', 'report kholo', 'meri report', 'रिपोर्ट खोलो', 'माझा रिपोर्ट', 'रिपोर्ट उघडा', 'আমার রিপোর্ট', 'রিপোর্ট খুলুন', 'என் அறிக்கை', 'ரிப்போர்ட்'] },
  { target: 'home', words: ['home kholo', 'ghar kholo', 'home page', 'घर खोलो'] },
]
export const VOICE_LANGUAGES: { code: string; words: string[] }[] = [
  { code: 'hi', words: ['hindi', 'हिंदी', 'हिन्दी'] }, { code: 'en', words: ['english', 'अंग्रेज़ी', 'अंग्रेजी', 'इंग्लिश'] },
  { code: 'mr', words: ['marathi', 'मराठी'] }, { code: 'bn', words: ['bengali', 'bangla', 'বাংলা', 'बांग्ला'] },
  { code: 'ta', words: ['tamil', 'தமிழ்', 'तमिल'] }, { code: 'te', words: ['telugu', 'తెలుగు', 'तेलुगु'] },
  { code: 'kn', words: ['kannada', 'ಕನ್ನಡ', 'कन्नड़'] }, { code: 'ml', words: ['malayalam', 'മലയാളം', 'मलयालम'] },
  { code: 'gu', words: ['gujarati', 'ગુજરાતી', 'गुजराती'] }, { code: 'pa', words: ['punjabi', 'ਪੰਜਾਬੀ', 'पंजाबी'] },
  { code: 'or', words: ['odia', 'oriya', 'ଓଡ଼ିଆ', 'उड़िया'] }, { code: 'as', words: ['assamese', 'অসমীয়া', 'असमिया'] },
  { code: 'ur', words: ['urdu', 'اردو', 'उर्दू'] },
]
const LANGUAGES = VOICE_LANGUAGES
// Words that turn a bare language name into a switch command:
// "hindi mein bolo", "english karo", "bhasha marathi", "switch to tamil".
const LANGUAGE_TRIGGERS = [
  'language', 'bhasha', 'भाषा', 'mein bolo', 'me bolo', 'mein karo', 'me karo',
  'mein baat', 'me baat', 'में बोलो', 'में करो', 'में बात', 'badlo', 'बदलो',
  'change', 'switch', 'karo', 'करो', 'bolo', 'बोलो', 'set karo', 'lagao',
  'मध्ये बोला', 'ভাষা', 'বলুন', 'மொழி', 'பேசுங்கள்',
]
const NUMBER_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, tees: 30,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'बीस': 20, 'तीस': 30,
  'दोन': 2, 'पाच': 5, 'सहा': 6, 'दहा': 10, 'वीस': 20,
  'এক': 1, 'দুই': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'দশ': 10, 'বিশ': 20,
  'ஒன்று': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4, 'ஐந்து': 5, 'பத்து': 10, 'இருபது': 20,
  'ఒకటి': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'పది': 10, 'ఇరవై': 20,
  // P2: mr (एक/तीन/चार/सात/आठ share the Hindi spellings above), bn, ta
  'नऊ': 9,
  'ছয়': 6, 'সাত': 7, 'আট': 8, 'নয়': 9, 'ত্রিশ': 30,
  'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8, 'ஒன்பது': 9, 'முப்பது': 30,
}
const UNITS = ['strip', 'strips', 'patti', 'packet', 'pack', 'bottle', 'box', 'dabba', 'स्ट्रिप', 'पट्टी', 'पैकेट', 'बोतल', 'डिब्बा', 'पट्टी', 'স্ট্রিপ', 'প্যাকেট', 'ஸ்ட்ரிப்', 'స్ట్రిప్', 'पाकीट', 'बाटली', 'বোতল', 'பாக்கெட்', 'பாட்டில்']
// Filler/trigger phrases stripped to leave the item as spoken.
const STRIP_PHRASES = [
  ...WANT_WORDS, ...LAB_WORDS.filter((w) => w !== 'test'),
  'hamko', 'humko', 'mujhe', 'mere ko', 'meri', 'mera', 'please', 'kripya', 'zara',
  'karana hai', 'karwana hai', 'karna hai', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'se',
  'हमको', 'मुझे', 'कृपया', 'कराना है', 'करना है', 'है', 'हैं',
  'मला', 'आम्हाला', 'कृपया', 'करायचे आहे', 'आहे',
  'আমাকে', 'আমার', 'করাতে হবে', 'আছে',
  'எனக்கு', 'செய்ய வேண்டும்',
  'నాకు', 'చేయించాలి',
].sort((a, b) => b.length - a.length)

export function normalizeTranscript(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[.,!?;:।"'“”‘’()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function has(text: string, words: string[]): string | undefined {
  return words.find((w) => text === w || text.includes(` ${w} `) || text.startsWith(`${w} `) || text.endsWith(` ${w}`))
}

function extractQuantity(text: string): { quantity: number; explicit: boolean; cleaned: string } {
  let cleaned = ` ${text} `
  const digit = cleaned.match(/\b(\d{1,3})\b/)
  if (digit) {
    const n = parseInt(digit[1], 10)
    if (n >= 1 && n <= 999) {
      cleaned = cleaned.replace(digit[0], ' ')
      for (const u of UNITS) cleaned = cleaned.replace(` ${u} `, ' ')
      return { quantity: n, explicit: true, cleaned: cleaned.trim().replace(/\s+/g, ' ') }
    }
  }
  for (const [word, n] of Object.entries(NUMBER_WORDS)) {
    // Only treat a number word as quantity when a unit/medicine context or
    // sentence-final position makes it unambiguous ("do goli", "paracetamol do").
    const withUnit = UNITS.some((u) => cleaned.includes(` ${word} ${u} `))
    const withMed = MEDICINE_WORDS.some((m) => cleaned.includes(` ${word} ${m} `))
    if (withUnit || withMed) {
      cleaned = cleaned.replace(` ${word} `, ' ')
      for (const u of UNITS) cleaned = cleaned.replace(` ${u} `, ' ')
      return { quantity: n, explicit: true, cleaned: cleaned.trim().replace(/\s+/g, ' ') }
    }
  }
  return { quantity: 1, explicit: false, cleaned: text }
}

function extractItem(text: string, keepMedicineWord: boolean): string | undefined {
  let s = ` ${text} `
  for (const p of STRIP_PHRASES) {
    // Keep "ki dawai" style generic wording intact: don't strip possessives
    // when a medicine word follows (handled by caller passing full phrase).
    s = s.split(` ${p} `).join(' ')
  }
  if (!keepMedicineWord) {
    for (const m of MEDICINE_WORDS) s = s.split(` ${m} `).join(' ')
  }
  const item = s.trim().replace(/\s+/g, ' ')
  return item.length >= 2 ? item : undefined
}

export function parseVoiceIntent(raw: string): ParsedVoice {
  const text = normalizeTranscript(raw)
  const base = { quantity: 1, quantityExplicit: false, symptomOnly: false }
  if (!text) return { ...base, intent: 'unknown', confidence: 0, needsClarification: true }

  const tokens = text.split(' ')

  // Emergency red flags override every other routing (a medicine word in
  // the same sentence must not turn chest pain into a medicine request).
  const emergency = has(text, EMERGENCY)
  if (emergency && !has(text, EMERGENCY_NEGATED))
    return { ...base, intent: 'emergency', item: emergency, confidence: 0.97, needsClarification: false, symptomOnly: true }

  const medWord = has(text, MEDICINE_WORDS)
  const want = has(text, WANT_WORDS)
  const knownMed = has(text, KNOWN_MEDICINES)
  const symptom = has(text, SYMPTOMS)
  const labWord = has(text, LAB_WORDS)
  const knownTest = has(text, KNOWN_TESTS)
  const doctorWord = has(text, DOCTOR_WORDS)

  // Confirm / cancel: short answers only, never when a real request rides along.
  if (tokens.length <= 4 && !medWord && !knownMed && !labWord) {
    if (has(text, CANCEL)) return { ...base, intent: 'cancel', confidence: 0.95, needsClarification: false }
    if (has(text, CONFIRM)) return { ...base, intent: 'confirm', confidence: 0.95, needsClarification: false }
  }
  // "dawai nahi chahiye" / "test nahi karana" — a refusal, never a request.
  // (A doctor ask in the same breath still wins below: "dawai nahi
  // chahiye, doctor dikhao" -> doctor.)
  const negatedWant = has(text, NEGATED_WANT)
  if (negatedWant && !doctorWord)
    return { ...base, intent: 'cancel', confidence: 0.93, needsClarification: false }
  // Back is history-back, not "home" (jo bole vo khule: peeche = peeche).
  if (tokens.length <= 4 && has(text, BACK_WORDS) && !medWord && !knownMed)
    return { ...base, intent: 'back', confidence: 0.92, needsClarification: false }
  if (has(text, READ_ALOUD) && !medWord && !knownMed)
    return { ...base, intent: 'read-aloud', confidence: 0.9, needsClarification: false }
  if (has(text, REFILL))
    return { ...base, intent: 'refill', confidence: 0.9, needsClarification: false }

  const { quantity, explicit, cleaned } = extractQuantity(text)
  const qty = { quantity, quantityExplicit: explicit, symptomOnly: false }

  // Language switch: 'language Hindi', 'Hindi mein bolo', 'english karo',
  // 'bhasha marathi', 'switch to tamil', or a bare language name alone.
  // Guard: a real health request riding along ("hindi mein paracetamol
  // chahiye") is NOT a switch unless an explicit language word is used.
  {
    const explicitLangWord = has(text, ['language', 'bhasha', 'भाषा', 'badlo', 'बदलो', 'switch', 'change language'])
    const healthContent = medWord || knownMed || labWord || knownTest || symptom
    if (explicitLangWord || (!healthContent && has(text, LANGUAGE_TRIGGERS))) {
      for (const l of LANGUAGES) if (has(text, l.words))
        return { ...qty, intent: 'navigate', target: 'language', language: l.code, confidence: 0.95, needsClarification: false }
    }
    if (tokens.length === 1) {
      for (const l of LANGUAGES) if (has(text, l.words))
        return { ...qty, intent: 'navigate', target: 'language', language: l.code, confidence: 0.9, needsClarification: false }
    }
  }
  // Direct navigation commands open immediately (no confirm needed in UI)
  for (const nav of NAV) {
    if (nav.target === 'login' || nav.target === 'help' || nav.target === 'find-medicine') {
      if (has(text, nav.words) && !knownMed && !(medWord && want))
        return { ...qty, intent: 'navigate', target: nav.target, confidence: 0.92, needsClarification: false }
    }
  }
  // Lab test: explicit test/lab word, or a known test + want/karana.
  if (labWord || (knownTest && (want || text.includes('karana') || text.includes('कराना')))) {
    const item = knownTest ? `${knownTest} test` : extractItem(cleaned, false)
    return {
      ...qty, intent: 'lab-test', item, symptomOnly: false,
      confidence: knownTest ? 0.92 : 0.8,
      needsClarification: !item,
    }
  }

  // Doctor: appointment/consult wording without a medicine ask.
  if (doctorWord && !knownMed && !(medWord && want && !negatedWant))
    return { ...qty, intent: 'doctor', confidence: 0.88, needsClarification: false }

  // Medicine: known medicine name, or medicine word + want, or want + item.
  if (knownMed || (medWord && want) || (want && tokens.length >= 2 && !symptom)) {
    // Generic symptom-medicine ask keeps its spoken wording for the pharmacist.
    const generic = !!symptom && !!medWord && !knownMed
    const item = knownMed
      ? extractItem(cleaned, false) || knownMed
      : generic
        ? `${symptom} ${medWord === 'dawai' || medWord === 'दवाई' ? (medWord === 'dawai' ? 'ki dawai' : 'की दवाई') : medWord}`
        : extractItem(cleaned, false)
    return {
      ...qty, intent: 'medicine', item, symptomOnly: false,
      confidence: knownMed ? 0.95 : item ? 0.85 : 0.45,
      needsClarification: !item,
    }
  }

  // Symptom only → consult route, never a medicine suggestion.
  if (symptom)
    return { ...qty, intent: 'symptom', item: symptom, confidence: 0.9, needsClarification: false, symptomOnly: true }

  // Navigation (incl. "ghar", "mera order kahan hai").
  for (const nav of NAV) {
    if (has(text, nav.words))
      return { ...qty, intent: 'navigate', target: nav.target, confidence: 0.85, needsClarification: false }
  }
  if (doctorWord) return { ...qty, intent: 'doctor', confidence: 0.7, needsClarification: false }

  return { ...qty, intent: 'unknown', confidence: 0.2, needsClarification: true }
}

/** Generic, non-diagnostic request wording for the symptom/consult route. */
export const GENERIC_CONSULT_REQUEST = 'Pharmacist consultation request'
