'use client'

// Voice hero flow (bol ke order). Implementation: ./voice-hero.tsx
// The old MediaRecorder + /api/v1/ai/voice-order screen is replaced by the
// on-device Web Speech flow with typed fallback; the API route is untouched.

export { VoiceHeroFlow as VoiceOrderView } from './voice-hero'
