# Zero-learning QA checklist

Papa's core principle: **"jo insan ko app nahi chalne aata hai unke liye
hai"** — this app exists for people who cannot operate apps: elderly,
low-literacy, first-smartphone rural users, often with a family member /
ASHA worker / pharmacist helping. Every patient-facing flow must pass
this checklist before it ships. If a flow needs explaining, the flow is
wrong, not the user.

## The checklist (verify per flow, on a low-end Android, in Hindi)

- [ ] **Assisted path exists**: a family member / ASHA / pharmacy can do
      it on behalf of the patient, with the patient's own OTP consent —
      never by sharing passwords/OTPs for login, never invisibly.
- [ ] **Big text by default**: large-text mode is ON unless the user
      turned it off (`src/lib/offline/display-prefs.ts`). Body text
      ≥ 18px effective; primary actions ≥ 20px.
- [ ] **Icon-first, word-always**: every action has a big icon AND a
      simple word (Hindi first). No icon-only mystery buttons, no
      English-only labels on patient flows.
- [ ] **Back + Home always visible**: "Peeche" and "Ghar" buttons with
      icons on every patient screen (`BackHomeBar`,
      `src/components/app/common/zero-learning.tsx`). The user can never
      get lost; there is no dead end.
- [ ] **One main action per screen**: one huge primary button
      (≥ 56px tall, full width on mobile). Secondary actions are
      visually quieter. No dense forms — split into steps.
- [ ] **Spoken simple errors**: errors say what happened + what to do in
      plain Hindi-first words, with a "Suniye" (listen) button that reads
      them aloud (`SpokenError`). Never error codes, never "Something
      went wrong" alone, never blame the user.
- [ ] **Honest states**: loading = skeleton + words; offline = say so and
      keep their work (outbox); unavailable feature = say so plainly and
      offer the working alternative (e.g. chat when video is off).
      Never fake success.
- [ ] **Numbers the way people speak**: OTP input is huge, numeric
      keypad, auto-advance where possible; money in ₹ rupees, not paise;
      dates/times in local spoken format.
- [ ] **Confirmation in words**: success screens say what happened and
      what happens next ("Request pharmacies ko bhej di gayi hai. Jawab
      aate hi khabar milegi.") — not just a green tick.
- [ ] **Sunlight + shaky hands**: ≥ 48px touch targets, high contrast
      (AA), no hover-only or swipe-only actions, works one-handed.
- [ ] **Voice where it helps**: speak/listen affordances on search and
      errors; typing is never the only way.

## Verified against this checklist (10/10 GAPS partition)

| Flow | Assisted | Big text | Icon+word | Back/Home | One action | Spoken errors | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Consult room (patient) | n/a (doctor+patient) | ✅ default-on | ✅ | ✅ BackHomeBar | ✅ consent → video → chat | ✅ SpokenError | Video-off state explains chat alternative |
| Assisted ordering (ASHA/pharmacy) | ✅ core flow | ✅ | ✅ | ✅ | ✅ 2 steps | ✅ | OTP = patient consent; success explains next step |
| Patient appointments list → consult | — | ✅ | ⚠️ list cards still dense/small text (pre-existing) | shell nav | ✅ one big consult button in detail | — | Card density flagged for design partition |
| Find medicine results | — | ✅ | ✅ | shell nav | ✅ + "Aur dikhayein" big button | existing ErrorState | Incremental rendering for low-end phones |

Known gaps (honest): appointment/doctor list cards use 11–12px metadata
text; several staff screens are English-first (acceptable for staff,
not for patients); spoken errors are wired on new flows, not yet
retro-fitted to every legacy patient screen.
