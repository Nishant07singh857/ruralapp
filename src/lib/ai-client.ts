// Central AI provider client.
//
// Provider: Zhipu AI (GLM models) via z-ai-web-dev-sdk. Patient data
// (prescription image for OCR, minimised order status for support
// chat) goes to THIS provider only, and only after guardAiRequest /
// aiProviderConfigured confirm a named provider + signed DPA in
// production (AI_PROVIDER_NAME + AI_PROVIDER_DPA_CONFIRMED=true).
//
// The SDK reads a `.z-ai-config` JSON file (cwd, $HOME, or /etc) —
// that file is gitignored and does NOT exist in a Render deploy
// unless added as a Secret File, so AI silently fell back. To make
// deploy config explicit, ZAI_BASE_URL + ZAI_API_KEY env vars are
// materialised into $HOME/.z-ai-config at first use. With neither
// env nor file, this throws and routes return their manual fallback
// (fail closed — no PHI leaves the system).
import { existsSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import path from 'path'

let materialised = false

export function ensureZaiConfig(): boolean {
  const candidates = [
    path.join(process.cwd(), '.z-ai-config'),
    path.join(homedir(), '.z-ai-config'),
    '/etc/.z-ai-config',
  ]
  if (candidates.some((p) => existsSync(p))) return true
  const baseUrl = process.env.ZAI_BASE_URL?.trim()
  const apiKey = process.env.ZAI_API_KEY?.trim() || process.env.AI_PROVIDER_API_KEY?.trim()
  if (!baseUrl || !apiKey) return false
  if (!materialised) {
    writeFileSync(
      path.join(homedir(), '.z-ai-config'),
      JSON.stringify({ baseUrl, apiKey }),
      { mode: 0o600 },
    )
    materialised = true
  }
  return true
}

export async function getZaiClient() {
  if (!ensureZaiConfig()) {
    throw new Error(
      'AI provider not configured: set ZAI_BASE_URL + ZAI_API_KEY env (or add .z-ai-config as a Render Secret File).',
    )
  }
  const ZAI = (await import('z-ai-web-dev-sdk')).default
  return ZAI.create()
}
