# Zero-Learning Design — the product's reason to exist

Papa's core principle: **"jo insan ko app nhi chalne aata hai unke liye hai"**
— this app is FOR people who cannot operate apps (low-literacy, elderly,
rural first-time smartphone users).

**The test:** a first-time low-literacy elderly rural user succeeds with
zero training. If a step needs explaining, the step is wrong.

## Checklist (every patient-facing flow must pass)

1. **Voice guidance every step, in the user's own language.** The app speaks
   what to do next; reading is never required to proceed.
2. **Picture/icon-first.** Big icons + one short line; text is a helper for
   family, not the interface.
3. **No typing required** anywhere in the patient flow. Typing may exist as
   an optional fallback, never as the only path.
4. **Mistake-proof spoken confirmations.** Before anything is posted,
   ordered, or paid: the app repeats it back aloud and waits for a spoken
   "haan/nahi" or a big ✅/❌ tap. Silence is never treated as yes.
5. **Back/home always visible.** One big 🏠 button on every screen; the user
   can never get lost.
6. **Errors spoken simply, never codes.** "Awaaz sunai nahi di, phir boliye"
   — not "Error 500 / NETWORK_ERROR". Every error says what to do next.
7. **One action per screen.** One giant primary button; no menus to learn.
8. **Forgiving.** Wrong tap = spoken "radd kar diya", nothing posted, no
   penalty, no dead end.
9. **No medical promises by the app.** Symptoms route to a pharmacist/doctor;
   the app never diagnoses, prescribes, or promises a medicine
   (Schedule H/H1/X gate is server-enforced).
10. **Payment needs its own explicit confirmation.** Voice can prepare an
    order; paying always needs a deliberate tap on a clear screen.

## Hero flow verification (voice: home mic → request → offer → checkout)

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| 1 | Spoken guidance each step | ✅ | `voice-hero.tsx` speaks onboarding, listening, readback confirm, posting, waiting, best offer, errors — in selected language (`src/lib/voice/speech.ts`, 13 locales) |
| 2 | Icon-first | ✅ | Giant mic (home + voice screen), 💊/🩺/🏠/✅/❌, min 56–64px targets, 20px+ text |
| 3 | No typing required | ✅ | Full flow by voice/tap; typed box is optional fallback only |
| 4 | Spoken confirmation | ✅ | Readback + auto-listen for haan/nahi + big ✅/❌; no-answer never = yes; same for best offer |
| 5 | Home always visible | ✅ | 🏠 button on voice screen; floating mic on all other patient screens |
| 6 | Simple spoken errors | ✅ | denied/unsupported/no-speech/posting-failure all mapped to simple spoken lines; no codes shown |
| 7 | One action per screen | ✅ | One giant mic; confirm card has only ✅/❌ |
| 8 | Forgiving | ✅ | "nahi"/cancel anywhere stops, posts nothing, speaks cancellation |
| 9 | No medical promise | ✅ | Symptom-only → pharmacist/doctor consult card, generic wording; Rx note spoken; parser tests pin this |
| 10 | Payment explicit | ⚠️ Partial | Voice stops at checkout screen for a deliberate payment tap — but checkout itself is not yet voice-guided/icon-first (next task) |

## Known gaps (honest)

- **Browser support:** SpeechRecognition works mainly in Chrome/Edge and
  Android Chrome (network-backed). Firefox / iOS Safari: typed fallback +
  spoken explanation. TTS readback is wider, but Indic voices depend on the
  device.
- **Checkout, cart, lab booking, doctor booking** screens are not yet
  zero-learning audited; voice hands off to them after confirmation.
- **New-language packs:** hero strings ship en+hi; other languages fall back
  to Hindi until the language packs land (recognition/TTS already speak the
  selected language).
- Real-device testing with elderly users in a village setting is still the
  only true proof of the zero-training test.
