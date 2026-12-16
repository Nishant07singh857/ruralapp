export const PENDING_VOICE_KEY = 'swasth-pending-voice'

// Perf: this key lives in this tiny module, NOT in patient/voice-hero.tsx.
// Patient home only needs the key; importing it from voice-hero pulled the
// whole voice flow (speech/intent/commands) towards the home first load.
export const VOICE_AUTOSTART_KEY = 'swasth-voice-autostart'
