# Voice operation — complete (papa: "voice se complete operate, jo bole vo khule, jo select kiya ho")

One floating mic on **every** screen (patient, pharmacy, doctor, lab,
delivery, admin, auth, public) operates the whole app. It hides only when
Voice Operation is OFF (top toggle) and on patient home / voice-order,
where the giant hero mic already lives.

## What voice can do

| Say | Result |
| --- | --- |
| "mera order kholo", "stock", "users kholo", "patients", "meri delivery" | That page opens immediately, spoken confirmation. Every non-detail page of every role is in the catalog (`src/lib/voice/commands.ts`); detail screens open by selecting the item. Ambiguous names (orders/appointments/dashboard) resolve to the speaker's own role. Another role's page is explained as blocked, never opened; guests are sent to login with `?next=` back to the page. |
| "hindi mein bolo", "english karo", "bhasha marathi", "switch to tamil", bare "বাংলা" | Language switches (all 13), persisted + server-synced via `chooseLanguage`, confirmed aloud in the new language. A health request riding along ("hindi mein paracetamol chahiye") is not a switch. |
| "pehla wala kholo", "dusra option select karo", "number 4 dabao", "select Apollo Pharmacy", "<name> dabao" | That visible item is selected/clicked and read back. Ambiguous name matches are listed, not guessed. |
| "naam mein Ramesh likho", "fill city with Patna", "yeh likho …" (focused field) | Field filled (React-controlled inputs included), value read back with how to correct it. Selects match by option text; checkboxes by haan/nahi. Unknown field → spoken list of fields on the screen. |
| "form padho" | Every field label + value read aloud (secrets masked as filled/empty). |
| "form bhej do" | Full readback first, then explicit haan/nahi (voice or tap), only then submit. |
| "page padho", "neeche karo", "upar karo", "wapas jao", "phir se bolo", "chup karo", "kya bol sakte hain" | Read screen + choices, scroll, history-back, repeat, stop speaking, role-specific examples. |
| "paracetamol chahiye", "sugar test karana hai", "bukhar hai" | Patient hero flow: readback + confirm before anything is posted; symptom alone routes to pharmacist/doctor consult, never a medicine suggestion. Pharmacy role lands on assisted ordering instead. |
| "seene me dard hai", "saans nahi aa rahi", "behosh", "ambulance bulao" | **Emergency**: spoken 112 guidance + one-tap `tel:112` button. Overrides everything, including a pending confirm and any medicine word in the same sentence. Denials ("seene me dard nahi hai") do not trigger it. |

## Safety gates (never voice-only)

- **Payment** buttons are never clicked by voice — the user is told to tap
  (same rule as hero checkout).
- **Consequential actions** (approve / reject / delete / cancel order /
  refund / logout / dispatch …) need a spoken readback + explicit "haan".
  A failed listen never guesses a yes; any other command cancels the
  pending confirm.
- **Secret fields** (password, OTP, PIN, CVV, card, `autocomplete`
  password/one-time-code/cc-*) are never filled or read back by voice;
  the field is focused and the user types it. Pincode is an address
  field and is fillable.
- **Refusals** ("dawai nahi chahiye") never become requests.
- Transcripts are never logged or sent anywhere by the voice layer.

## Error states (each spoken in simple words + typed fallback always shown)

Unsupported browser, mic permission denied, no speech heard, network
failure (recognition is server-backed in Chrome), aborted, unknown —
distinct lines in Hindi/English (`listenErrorLine`). Unknown commands
answer with role-specific examples, never a dead end.

## Honest limits

- SpeechRecognition ships mainly in Chrome/Edge/Android Chrome; Firefox
  and iOS Safari get the typed command box + readback TTS.
- Spoken operator lines are Hindi/English (Marathi uses Hindi lines);
  other languages hear the English line in their locale until the i18n
  catalogue carries operator strings. Page content itself is fully in
  the selected language, and recognition/TTS locales cover all 13.
- Selection works on visible buttons/links/tabs/options in `<main>`;
  canvas/map-only controls still need a tap.

## Code map

- `src/lib/voice/intent.ts` — health intent parser (+ emergency, back,
  negation, language triggers).
- `src/lib/voice/commands.ts` — all-role nav catalog + resolution,
  select/scroll/read/fill/submit parsers, safety gates, spoken lines.
- `src/components/app/common/voice-operator.tsx` — global operator UI,
  mounted in `app-shell.tsx` and public `_components.tsx` (lazy).
- `voice-hero.tsx` / `voice-first-entry.tsx` — patient need flow; page
  opens and language switches are immediate there too, emergency screen
  with 112 call.
- Tests: `tests/unit/voice-commands.test.ts`,
  `tests/unit/voice-intent.test.ts` (catalog completeness is asserted
  against `VIEW_PATHS`, so a new page without a voice name fails CI).
