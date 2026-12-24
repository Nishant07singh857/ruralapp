'use client'

// Patient-section voice operator (owner rule 2026-12-23: voice is
// patient section ONLY — public patient-facing pages + the patient
// panel; NEVER pharmacy/doctor/lab/delivery/ASHA/admin panels).
// One floating mic on patient screens that actually operates the app,
// not just the patient medicine flow:
//
//   "mera order kholo" / "dawai khojo"       -> that page opens at once
//   "hindi mein bolo" / "english karo"       -> language switches + spoken
//                                               confirmation in the new one
//   "pehla wala kholo" / "select <name>"     -> that item is selected
//   "naam mein Ramesh likho"                 -> field filled + read back
//   "form padho" / "form bhej do"            -> readback, confirm, submit
//   "page padho" / "neeche karo" / "wapas"   -> read / scroll / back
//   "paracetamol chahiye" / "bukhar hai"     -> patient hero flow (confirm
//                                               before anything is posted)
//   "seene me dard hai"                      -> emergency: 112 guidance +
//                                               one-tap call, nothing else
//
// Safety: navigation/selection execute immediately (jo bole vo khule);
// consequential actions (approve/delete/cancel...) need a spoken
// "haan" after readback; payment is never completed by voice (tap
// required, same rule as checkout); password/OTP/PIN/card fields are
// never filled or read back. Errors (denied / no-speech / network /
// unsupported) are spoken in simple words with a typed fallback always
// visible. Transcripts are never logged or sent anywhere by this file.
//
// Hidden when Voice Operation is OFF (top toggle), and on the patient
// home / voice-order screens where the giant hero mic already lives.

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Check, Mic, Phone, Volume2, X } from 'lucide-react'
import { useAppStore, type Lang, type ViewKey } from '@/store/app-store'
import { parseVoiceIntent, normalizeTranscript, type ParsedVoice } from '@/lib/voice/intent'
import {
  parseVoiceCommand,
  resolveVoiceNavigation,
  isSensitiveField,
  classifyVoiceAction,
  openedLine,
  blockedLine,
  emergencyLine,
  listenErrorLine,
  voiceHelpLine,
} from '@/lib/voice/commands'
import { listenOnce, speak, stopSpeaking, recognitionSupported, type ListenHandle } from '@/lib/voice/speech'
import { PENDING_VOICE_KEY } from '@/lib/voice/pending'
import { useVoiceOperation } from './top-toggles'
import { chooseLanguage } from '@/components/app/layout/language-picker'

const hi = (lang: string) => lang === 'hi' || lang === 'mr'
const line = (lang: string, en: string, hindi: string) => (hi(lang) ? hindi : en)

interface PendingConfirm {
  label: string
  run: () => void
}

function isVisible(el: Element): boolean {
  const h = el as HTMLElement
  if (h.closest('[data-voice-operator]')) return false
  const rect = h.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return false
  const style = window.getComputedStyle(h)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

function elementLabel(el: Element): string {
  const h = el as HTMLElement
  return (
    h.getAttribute('aria-label') ||
    h.getAttribute('title') ||
    (h as HTMLInputElement).placeholder ||
    h.innerText ||
    h.textContent ||
    ''
  ).replace(/\s+/g, ' ').trim()
}

/** Clickable things the user can select by voice, in reading order. */
function selectableElements(): HTMLElement[] {
  const main = document.querySelector('main') || document.body
  const els = Array.from(
    main.querySelectorAll<HTMLElement>('button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"]'),
  ).filter((el) => isVisible(el) && !(el as HTMLButtonElement).disabled && elementLabel(el).length > 0)
  // Drop nested duplicates (a button inside a link etc.): keep outermost.
  return els.filter((el) => !els.some((other) => other !== el && other.contains(el)))
}

interface FormField {
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  label: string
  sensitive: boolean
}

function formFields(): FormField[] {
  const root = document.querySelector('main') || document.body
  const els = Array.from(
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'),
  ).filter((el) => {
    if (!isVisible(el) || el.disabled || (el as HTMLInputElement).readOnly) return false
    const type = (el as HTMLInputElement).type
    return !['hidden', 'submit', 'button', 'reset', 'image'].includes(type)
  })
  return els.map((el) => {
    let label = el.getAttribute('aria-label') || ''
    if (!label && el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      label = lab?.textContent?.trim() || ''
    }
    if (!label) label = el.closest('label')?.textContent?.trim() || ''
    if (!label) label = (el as HTMLInputElement).placeholder || el.name || el.id || 'field'
    label = label.replace(/\s+/g, ' ').replace(/\*$/, '').trim()
    return {
      el,
      label,
      sensitive: isSensitiveField({
        type: (el as HTMLInputElement).type,
        name: el.name,
        label,
        autocomplete: el.getAttribute('autocomplete'),
      }),
    }
  })
}

/** Set a React-controlled field's value the way a real keystroke would. */
function setFieldValue(el: FormField['el'], value: string): boolean {
  if (el instanceof HTMLSelectElement) {
    const wanted = normalizeTranscript(value)
    const opt = Array.from(el.options).find(
      (o) => normalizeTranscript(o.text).includes(wanted) || normalizeTranscript(o.value) === wanted,
    )
    if (!opt) return false
    el.value = opt.value
  } else if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const yes = /^(haan|han|yes|true|on|हाँ|हां)$/.test(normalizeTranscript(value))
    if (el.checked !== yes) el.click()
    return true
  } else {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    if (setter) setter.call(el, value)
    else el.value = value
  }
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
}

function fieldDisplayValue(f: FormField, lang: string): string {
  if (f.sensitive) {
    const filled = (f.el as HTMLInputElement).value?.length > 0
    return filled ? line(lang, 'filled (hidden)', 'भरा है (छिपा है)') : line(lang, 'empty', 'खाली है')
  }
  if (f.el instanceof HTMLSelectElement) return f.el.options[f.el.selectedIndex]?.text || ''
  if (f.el instanceof HTMLInputElement && f.el.type === 'checkbox')
    return f.el.checked ? line(lang, 'yes', 'हाँ') : line(lang, 'no', 'नहीं')
  return (f.el as HTMLInputElement).value || ''
}

export function VoiceOperator() {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const session = useAppStore((s) => s.session)
  const lang = useAppStore((s) => s.lang) as string
  const setLang = useAppStore((s) => s.setLang)
  const setView = useAppStore((s) => s.setView)
  const setAuthView = useAppStore((s) => s.setAuthView)
  const view = useAppStore((s) => s.view)
  const isChatOpen = useAppStore((s) => s.isChatOpen)
  const [voiceOn] = useVoiceOperation()

  const [open, setOpen] = React.useState(false)
  const [listening, setListening] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [heard, setHeard] = React.useState('')
  const [typed, setTyped] = React.useState('')
  const [emergency, setEmergency] = React.useState(false)
  const [confirmLabel, setConfirmLabel] = React.useState<string | null>(null)

  const listenRef = React.useRef<ListenHandle | null>(null)
  const pendingRef = React.useRef<PendingConfirm | null>(null)
  const lastSpokenRef = React.useRef('')
  const handleRef = React.useRef<(text: string) => void>(() => {})
  const langRef = React.useRef(lang)
  React.useEffect(() => { langRef.current = lang }, [lang])

  const startListening = React.useCallback(() => {
    if (!recognitionSupported()) {
      const text = listenErrorLine('unsupported', langRef.current)
      lastSpokenRef.current = text
      setMessage(text)
      setOpen(true)
      speak(text, langRef.current)
      return
    }
    stopSpeaking()
    setEmergency(false)
    setListening(true)
    setOpen(true)
    setMessage(line(langRef.current, 'Listening… speak now', 'सुन रहा हूँ… बोलिए'))
    listenRef.current = listenOnce({
      lang: langRef.current,
      onInterim: (text) => setHeard(text),
      onFinal: (text) => {
        setListening(false)
        handleRef.current(text)
      },
      onError: (error) => {
        setListening(false)
        // A pending confirm must never be guessed from a failed listen.
        const text = listenErrorLine(error, langRef.current)
        lastSpokenRef.current = text
        setMessage(text)
        setOpen(true)
        speak(text, langRef.current)
      },
      onEnd: () => setListening(false),
    })
  }, [])

  const say = React.useCallback((text: string, thenListen = false, speakLang?: string) => {
    lastSpokenRef.current = text
    setMessage(text)
    setOpen(true)
    speak(text, speakLang || langRef.current, {
      onEnd: () => {
        if (thenListen && recognitionSupported()) startListening()
      },
    })
  }, [startListening])

  React.useEffect(() => () => {
    listenRef.current?.stop()
    stopSpeaking()
  }, [])

  function askConfirm(label: string, run: () => void, readbackPrefix?: string) {
    pendingRef.current = { label, run }
    setConfirmLabel(label)
    const prompt = line(lang, `"${label}" — shall I do this? Say yes or no.`, `"${label}" — क्या मैं यह कर दूँ? हाँ या नहीं बोलिए।`)
    say(readbackPrefix ? `${readbackPrefix}. ${prompt}` : prompt, true)
  }

  function clickElement(el: HTMLElement) {
    const label = elementLabel(el)
    // Action-type gate: order placement (COD included) and risky actions
    // need an explicit confirm; payment is tap-only. Signals are the
    // element's data-voice-action, checkout context and submit/amount
    // structure — not the label alone.
    const decision = classifyVoiceAction({
      label,
      actionType: el.getAttribute('data-voice-action') || el.getAttribute('data-action-type'),
      isSubmit: (el as HTMLButtonElement).type === 'submit',
      inForm: Boolean(el.closest('form')),
      view,
      pathname,
    })
    if (decision.tapOnly) {
      say(line(lang,
        `"${label}" is a payment step. For safety, please tap it yourself — voice will not pay.`,
        `"${label}" भुगतान का कदम है। सुरक्षा के लिए कृपया खुद दबाएँ — आवाज़ से भुगतान नहीं होगा।`))
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.focus?.()
      return
    }
    if (decision.requiresConfirm) {
      const readback = decision.type === 'order-placement'
        ? line(lang,
            `This will place your order: ${label}. Cash on delivery orders are placed only after you confirm.`,
            `इससे आपका ऑर्डर हो जाएगा: ${label}। कैश ऑन डिलीवरी ऑर्डर भी आपकी पक्की हाँ के बाद ही होगा।`)
        : undefined
      askConfirm(label, () => {
        el.click()
        say(line(lang, `Done: ${label}.`, `हो गया: ${label}।`))
      }, readback)
      return
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.click()
    say(line(lang, `Selected: ${label}.`, `चुन लिया: ${label}।`))
  }

  function selectOrdinal(index: number) {
    const els = selectableElements()
    const el = index === -1 ? els[els.length - 1] : els[index - 1]
    if (!el) {
      say(line(lang,
        `There are only ${els.length} choices on this screen. Say a smaller number, or the name.`,
        `इस स्क्रीन पर सिर्फ़ ${els.length} विकल्प हैं। छोटा नंबर बोलिए, या नाम बोलिए।`))
      return
    }
    clickElement(el)
  }

  function selectByName(name: string) {
    const wanted = normalizeTranscript(name)
    const els = selectableElements()
    const matches = els
      .map((el) => ({ el, label: normalizeTranscript(elementLabel(el)) }))
      .filter((m) => m.label && (m.label.includes(wanted) || wanted.includes(m.label)))
      .sort((a, b) => a.label.length - b.label.length)
    if (!matches.length) {
      say(line(lang,
        `I could not find "${name}" on this screen. Say "page padho" to hear what is here.`,
        `इस स्क्रीन पर "${name}" नहीं मिला। "पेज पढ़ो" बोलिए, मैं सुनाता हूँ क्या-क्या है।`))
      return
    }
    if (matches.length > 1 && matches[0].label !== wanted && matches[1].label.length === matches[0].label.length) {
      const names = matches.slice(0, 3).map((m) => elementLabel(m.el)).join(', ')
      say(line(lang, `More than one match: ${names}. Say the full name or the number.`, `एक से ज़्यादा मिले: ${names}। पूरा नाम या नंबर बोलिए।`))
      return
    }
    clickElement(matches[0].el)
  }

  function readPage() {
    const main = document.querySelector('main') || document.body
    const parts: string[] = []
    main.querySelectorAll('h1, h2, h3').forEach((h) => {
      const t = h.textContent?.replace(/\s+/g, ' ').trim()
      if (t && isVisible(h)) parts.push(t)
    })
    const choices = selectableElements().slice(0, 8).map((el) => elementLabel(el)).filter(Boolean)
    const text = [
      parts.slice(0, 4).join('. '),
      choices.length
        ? line(lang, `You can say: ${choices.join(', ')}. Or "pehla wala kholo".`, `आप बोल सकते हैं: ${choices.join(', ')}। या "पहला वाला खोलो"।`)
        : '',
    ].filter(Boolean).join(' ')
    say(text || line(lang, 'Nothing to read on this screen.', 'इस स्क्रीन पर पढ़ने को कुछ नहीं है।'))
  }

  function readForm(): string {
    const fields = formFields()
    if (!fields.length) return line(lang, 'There is no form on this screen.', 'इस स्क्रीन पर कोई फ़ॉर्म नहीं है।')
    return fields
      .map((f) => `${f.label}: ${fieldDisplayValue(f, lang) || line(lang, 'empty', 'खाली')}`)
      .join('. ')
  }

  function fillForm(fieldQuery: string, value: string) {
    const fields = formFields()
    if (!fields.length) {
      say(line(lang, 'There is no form on this screen to fill.', 'इस स्क्रीन पर भरने के लिए कोई फ़ॉर्म नहीं है।'))
      return
    }
    const wanted = normalizeTranscript(fieldQuery)
    const matches = fields.filter((f) => {
      const label = normalizeTranscript(f.label)
      const name = normalizeTranscript(f.el.name || '')
      return label.includes(wanted) || wanted.includes(label) || (name && name.includes(wanted.replace(/\s/g, '')))
    })
    if (!matches.length) {
      const names = fields.filter((f) => !f.sensitive).map((f) => f.label).join(', ')
      say(line(lang,
        `I could not find the "${fieldQuery}" field. Fields here: ${names}.`,
        `"${fieldQuery}" वाला खाना नहीं मिला। यहाँ खाने हैं: ${names}।`))
      return
    }
    const field = matches[0]
    if (field.sensitive) {
      say(line(lang,
        `"${field.label}" is secret. For your safety, please type it yourself — voice will never fill or speak it.`,
        `"${field.label}" गुप्त है। आपकी सुरक्षा के लिए कृपया खुद लिखें — आवाज़ से यह कभी नहीं भरा या बोला जाएगा।`))
      field.el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      field.el.focus()
      return
    }
    if (!setFieldValue(field.el, value)) {
      say(line(lang,
        `"${value}" is not one of the choices for ${field.label}. Please say a choice from the list.`,
        `"${value}" ${field.label} के विकल्पों में नहीं है। सूची में से कोई विकल्प बोलिए।`))
      return
    }
    field.el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // Readback: what was filled, and how to fix it. Filling is reversible,
    // so no confirm gate — but the user always hears exactly what went in.
    say(line(lang,
      `Filled ${field.label}: ${fieldDisplayValue(field, lang)}. If wrong, say "${field.label} mein ... likho" again.`,
      `${field.label} में भर दिया: ${fieldDisplayValue(field, lang)}। गलत हो तो फिर बोलिए: "${field.label} में ... लिखो"।`))
  }

  function submitForm() {
    const fields = formFields()
    const submitBtn = selectableElements().find(
      (el) => (el as HTMLButtonElement).type === 'submit' || /submit|bhej|भेज|save|सहेज|जमा/.test(normalizeTranscript(elementLabel(el))),
    )
    if (!fields.length && !submitBtn) {
      say(line(lang, 'There is no form to send on this screen.', 'इस स्क्रीन पर भेजने के लिए कोई फ़ॉर्म नहीं है।'))
      return
    }
    if (submitBtn && classifyVoiceAction({
      label: elementLabel(submitBtn),
      actionType: submitBtn.getAttribute('data-voice-action') || submitBtn.getAttribute('data-action-type'),
      isSubmit: true, inForm: true, view, pathname,
    }).tapOnly) {
      say(line(lang,
        'This form ends in payment. Please check it and tap the payment button yourself.',
        'इस फ़ॉर्म के अंत में भुगतान है। कृपया जाँचकर भुगतान बटन खुद दबाएँ।'))
      return
    }
    // Readback + explicit confirm before anything is sent.
    askConfirm(line(lang, 'Send this form', 'यह फ़ॉर्म भेजना'), () => {
      if (submitBtn) submitBtn.click()
      else fields[0]?.el.closest('form')?.requestSubmit()
      say(line(lang, 'Form sent.', 'फ़ॉर्म भेज दिया।'))
    }, readForm())
  }

  function openNavigation(raw: string): boolean {
    const nav = resolveVoiceNavigation(raw, session?.role)
    if (!nav) return false
    const { entry, blocked, path } = nav
    if (blocked) {
      say(blockedLine(entry.labelEn, entry.labelHi, lang, !!session))
      if (!session) router.push(`/login${path ? `?next=${encodeURIComponent(path)}` : ''}`)
      return true
    }
    if (entry.authView) setAuthView(entry.authView)
    else if (entry.path) router.push(entry.path)
    else if (entry.view) setView(entry.view as ViewKey)
    say(openedLine(entry.labelEn, entry.labelHi, lang))
    return true
  }

  function handleHealthIntent(parsed: ParsedVoice): boolean {
    const role = session?.role
    const isPatient = !role || role === 'PATIENT' || role === 'FAMILY_MEMBER'
    if (!isPatient) {
      if (role === 'PHARMACY_ADMIN' || role === 'PHARMACIST' || role === 'ASHA_WORKER') {
        setView('ph-assisted')
        say(line(lang, 'Assisted ordering opened — help the patient order here.', 'सहायता ऑर्डर खुल गया — यहाँ मरीज़ की मदद करें।'))
      } else {
        say(line(lang,
          'Medicine requests are for the patient role. Say one of your pages, or "what can I say".',
          'दवा की माँग मरीज़ रोल के लिए है। अपने पेज का नाम बोलिए, या "क्या बोल सकते हैं" बोलिए।'))
      }
      return true
    }
    // Hand over to the hero flow: it reads back and confirms before
    // posting anything (symptom -> consult route, never a prescription).
    try { sessionStorage.setItem(PENDING_VOICE_KEY, JSON.stringify(parsed)) } catch { /* ignore */ }
    if (!session) {
      say(line(lang, 'I heard you. Please log in, then I will confirm your need.', 'सुन लिया। कृपया लॉगिन करें, फिर मैं आपकी ज़रूरत पक्की करूँगा।'))
      router.push('/login?next=%2Fapp%2Fvoice-order')
    } else {
      setView('voice-order')
    }
    return true
  }

  function handleTranscript(raw: string) {
    const text = raw.trim()
    if (!text) return
    setHeard(text)
    const parsed = parseVoiceIntent(text)

    // Emergency first, always.
    if (parsed.intent === 'emergency') {
      pendingRef.current = null
      setConfirmLabel(null)
      setEmergency(true)
      say(emergencyLine(lang))
      return
    }

    // A pending confirm consumes haan/nahi; anything else cancels it and
    // is treated as a fresh command (never guess a yes).
    if (pendingRef.current) {
      const pending = pendingRef.current
      pendingRef.current = null
      setConfirmLabel(null)
      if (parsed.intent === 'confirm') {
        pending.run()
        return
      }
      if (parsed.intent === 'cancel') {
        say(line(lang, 'Okay, cancelled. Nothing was done.', 'ठीक है, रद्द कर दिया। कुछ नहीं किया गया।'))
        return
      }
      // fall through with the new command
    }

    // Language switch: immediate, confirmed in the NEW language.
    if (parsed.intent === 'navigate' && parsed.target === 'language' && parsed.language) {
      const code = parsed.language as Lang
      chooseLanguage(code, setLang, false)
      const confirmText =
        code === 'hi' ? 'हिंदी हो गई। अब हिंदी में बोलिए।'
        : code === 'en' ? 'English is on. Speak in English now.'
        : line(lang, 'Language changed.', 'भाषा बदल गई।')
      say(confirmText, false, code)
      return
    }

    if (parsed.intent === 'back') {
      window.history.back()
      say(line(lang, 'Going back.', 'वापस जा रहा हूँ।'))
      return
    }

    // Operating commands (select / scroll / read / fill / submit / help).
    const cmd = parseVoiceCommand(text)
    if (cmd) {
      switch (cmd.kind) {
        case 'select-ordinal': selectOrdinal(cmd.index); return
        case 'select-name': selectByName(cmd.name); return
        case 'scroll': {
          const main = document.querySelector('main')
          const amount = Math.round(window.innerHeight * 0.7)
          ;(main || window).scrollBy({ top: cmd.direction === 'down' ? amount : -amount, behavior: 'smooth' })
          say(cmd.direction === 'down' ? line(lang, 'Scrolled down.', 'नीचे कर दिया।') : line(lang, 'Scrolled up.', 'ऊपर कर दिया।'))
          return
        }
        case 'read-page': readPage(); return
        case 'read-form': say(readForm()); return
        case 'repeat': say(lastSpokenRef.current || voiceHelpLine(session?.role, lang)); return
        case 'stop-speaking': stopSpeaking(); setMessage(''); return
        case 'help': say(voiceHelpLine(session?.role, lang)); return
        case 'submit-form': submitForm(); return
        case 'fill-form': fillForm(cmd.field, cmd.value); return
        case 'dictate': {
          const active = document.activeElement as HTMLElement | null
          const fields = formFields()
          const focused = fields.find((f) => f.el === active)
          if (focused && !focused.sensitive) {
            setFieldValue(focused.el, cmd.value)
            say(line(lang, `Written in ${focused.label}: ${cmd.value}.`, `${focused.label} में लिख दिया: ${cmd.value}।`))
          } else if (focused?.sensitive) {
            say(line(lang, 'That field is secret — please type it yourself.', 'यह खाना गुप्त है — कृपया खुद लिखें।'))
          } else {
            say(line(lang,
              'Tap the box first, then say "yeh likho" and your words. Or say the field name: "naam mein Ramesh likho".',
              'पहले खाने पर दबाएँ, फिर "यह लिखो" बोलकर अपनी बात बोलें। या खाने का नाम बोलें: "नाम में रमेश लिखो"।'))
          }
          return
        }
      }
    }

    // Read-aloud of the current screen.
    if (parsed.intent === 'read-aloud') {
      readPage()
      return
    }

    // Explicit page-open phrasing opens the page at once ("doctor kholo",
    // "test page dikhao") — jo bole vo khule, no confirm round-trip.
    if (/\b(kholo|khol do|open|dikhao|page|screen)\b|खोलो|दिखाओ/.test(normalizeTranscript(text))) {
      if (openNavigation(text)) return
    }

    // Health needs go to the patient hero confirm flow.
    if (['medicine', 'lab-test', 'doctor', 'refill', 'symptom'].includes(parsed.intent)) {
      handleHealthIntent(parsed)
      return
    }

    // Navigation: jo bole vo khule — open immediately, no confirm.
    if (openNavigation(text)) return

    if (parsed.intent === 'confirm' || parsed.intent === 'cancel') {
      say(line(lang, 'Tap the mic and say a page name, or "what can I say".', 'माइक दबाकर पेज का नाम बोलिए, या "क्या बोल सकते हैं" बोलिए।'))
      return
    }

    // Unknown: never a dead end — examples for this role + typed fallback.
    say(line(lang,
      `Sorry, I did not understand "${text}". ${voiceHelpLine(session?.role, lang)}`,
      `माफ़ करें, "${text}" समझ नहीं आया। ${voiceHelpLine(session?.role, lang)}`))
  }
  React.useEffect(() => {
    handleRef.current = handleTranscript
  })

  const isPatientHome =
    (!session || session.role === 'PATIENT' || session.role === 'FAMILY_MEMBER') &&
    (view === 'home' || view === 'voice-order') &&
    pathname.startsWith('/app')
  // Chat panel spans the full phone width from the left corner, so the
  // right-corner mic would sit on top of its input. Hide the mic while
  // chat is open (closed chat button stays in the opposite corner).
  React.useEffect(() => {
    if (!isChatOpen) return
    listenRef.current?.stop()
    setListening(false)
    setOpen(false)
    stopSpeaking()
  }, [isChatOpen])
  const isAuthScreenEarly = ['/login', '/register', '/forgot-password', '/reset-password', '/pharmacy-register'].includes(pathname)
  // Patient section ONLY: partner/ASHA/admin panels never render the
  // mic (live-panel audit 2026-12-24 found it floating on pharmacy,
  // doctor, lab, delivery and admin). No session = auth/public shell,
  // which stays clean too — public pages carry their own VoiceNavButton.
  const isNonPatientRole = !session || (session.role !== 'PATIENT' && session.role !== 'FAMILY_MEMBER')
  React.useEffect(() => {
    if (!isNonPatientRole) return
    listenRef.current?.stop()
    setListening(false)
    setOpen(false)
    stopSpeaking()
  }, [isNonPatientRole])
  if (!voiceOn || isPatientHome || isNonPatientRole || isChatOpen || isAuthScreenEarly) return null

  // Floating mic: tablet/laptop only. On phones the bottom nav Voice
  // orb + sticky CTAs own that corner (overlap bugs 2026-12-13/16);
  // auth screens stay clean at every size (owner rule 2026-12-16).
  return (
    <div data-voice-operator className="fixed right-4 z-40 hidden flex-col items-end gap-2 min-[600px]:bottom-6 min-[600px]:flex">
      {/* Persistent live region: mounted even while the panel is
          closed so message changes are announced (panel itself is
          not a live region — it mounts together with its text). */}
      <span className="sr-only" role="status" aria-live="polite">{message}</span>
      {open && (
        <div className="w-[min(calc(100vw-2rem),24rem)] rounded-sheet border border-sw-hairline bg-sw-card p-4 shadow-float">
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="text-base font-medium leading-relaxed">{message || voiceHelpLine(session?.role, lang)}</p>
            <button
              type="button"
              aria-label={line(lang, 'Close voice panel', 'आवाज़ पैनल बंद करो')}
              className="grid size-12 shrink-0 place-items-center rounded-full hover:bg-muted"
              onClick={() => { setOpen(false); stopSpeaking() }}
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          {heard && (
            <p className="mb-2 text-sm text-muted-foreground">
              {line(lang, `You said: ${heard}`, `आपने कहा: ${heard}`)}
            </p>
          )}
          {emergency && (
            <a
              href="tel:112"
              className="pressable mb-2 flex min-h-14 items-center justify-center gap-2 rounded-full bg-destructive px-4 text-lg font-bold text-white"
            >
              <Phone className="h-6 w-6" aria-hidden /> 112 — {line(lang, 'Call now', 'अभी कॉल करें')}
            </a>
          )}
          {confirmLabel && (
            <div className="mb-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="pressable min-h-12 rounded-full bg-sw-forest px-4 font-semibold text-white"
                onClick={() => handleTranscript('haan')}
              >
                <Check className="me-1.5 inline h-5 w-5" aria-hidden />{line(lang, 'Yes', 'हाँ')}
              </button>
              <button
                type="button"
                className="pressable min-h-12 rounded-full border border-sw-hairline px-4 font-semibold"
                onClick={() => handleTranscript('nahi')}
              >
                <X className="me-1.5 inline h-5 w-5" aria-hidden />{line(lang, 'No', 'नहीं')}
              </button>
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(ev) => {
              ev.preventDefault()
              if (typed.trim()) {
                handleTranscript(typed.trim())
                setTyped('')
              }
            }}
          >
            <input
              value={typed}
              onChange={(ev) => setTyped(ev.target.value)}
              placeholder={line(lang, 'Or type a command…', 'या कमांड लिखिए…')}
              aria-label={line(lang, 'Type a voice command', 'आवाज़ कमांड लिखिए')}
              className="min-h-12 min-w-0 flex-1 rounded-full border border-input bg-sw-card px-4 text-base outline-none focus:ring-2 focus:ring-ring"
            />
            <button type="submit" className="pressable min-h-12 shrink-0 rounded-full border border-sw-hairline px-4 font-medium">
              {line(lang, 'Send', 'भेजो')}
            </button>
          </form>
          <button
            type="button"
            className="pressable mt-2 flex min-h-12 items-center gap-2 rounded-full px-2 text-base font-semibold text-sw-forest"
            onClick={() => say(message || voiceHelpLine(session?.role, lang))}
          >
            <Volume2 className="h-5 w-5" aria-hidden /> {line(lang, 'Listen again', 'फिर सुनो')}
          </button>
        </div>
      )}
      <button
        type="button"
        aria-label={listening ? line(lang, 'Listening… tap to stop', 'सुन रहा हूँ… रोकने के लिए दबाएँ') : line(lang, 'Voice — speak to operate', 'आवाज़ — बोलकर चलाएँ')}
        aria-pressed={listening}
        onClick={() => {
          if (listening) {
            listenRef.current?.stop()
            setListening(false)
            return
          }
          startListening()
        }}
        className={`flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-xl transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring ${
          listening
            ? 'animate-pulse border-destructive/40 bg-destructive text-white'
            : 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
        }`}
      >
        <Mic className={`h-8 w-8 ${listening ? 'motion-safe:animate-pulse' : ''}`} aria-hidden />
      </button>
    </div>
  )
}
