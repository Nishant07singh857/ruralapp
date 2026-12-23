// Real JWT-based auth using jose + bcryptjs.
// Issues HTTP-only cookies (swasth-token + swasth-session).
// Replaces the previous mock-session approach.

import { SignJWT, jwtVerify, JWTPayload } from 'jose'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { log } from '@/lib/logger'

// JWT secret is resolved lazily (not at module load) so `next build` does
// not fail when the env var is only present at runtime. In production a
// missing/short secret is a hard error at sign/verify time (fail fast);
// in development we fall back to a per-process random secret with a warning.
let cachedSecret: Uint8Array | null = null
let warnedDevSecret = false
function getSecret(): Uint8Array {
  if (cachedSecret) return cachedSecret
  const secret = process.env.JWT_SECRET
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be set to at least 32 characters in production')
    }
    cachedSecret = new TextEncoder().encode(secret)
  } else if (secret) {
    if (secret.length < 32 && !warnedDevSecret) {
      warnedDevSecret = true
      log.warn({ msg: '[auth] JWT_SECRET is shorter than 32 characters; use a longer secret' })
    }
    cachedSecret = new TextEncoder().encode(secret)
  } else {
    if (!warnedDevSecret) {
      warnedDevSecret = true
      log.warn({ msg: '[auth] JWT_SECRET not set; using a random per-process dev secret (sessions reset on restart)' })
    }
    cachedSecret = crypto.randomBytes(32)
  }
  return cachedSecret
}
const EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d'
const TOKEN_COOKIE = 'swasth-token'

export interface SessionPayload extends JWTPayload {
  userId: string
  role: string
  name: string
  email: string
  pharmacyId?: string
  doctorId?: string
  patientId?: string
  labId?: string
  roles?: string[] // every role this identity holds (server-verified at issue)
  tv?: number // tokenVersion at issue; revocation check in getSession
  sid?: string // refresh-family id this access token belongs to (per-device logout denylist); absent = no refresh family
  // jti (JWTPayload) is always set by signSession: per-token logout denylist key
  mfaAt?: number // epoch sec of last MFA verify (step-up)
  familyMemberId?: string // active family profile under this login (consent-checked)
  assistedBy?: string // assistant userId when this is a scoped assisted session
  scope?: string[] // assisted-session scope; absent = full own session
  mustChangePassword?: boolean // admin-created ID: temp password not yet replaced; APIs gated until changed
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (!hash) return false
  try {
    return bcrypt.compare(plain, hash)
  } catch {
    return false
  }
}

export async function signSession(payload: Omit<SessionPayload, 'iat' | 'exp'>, expiresIn: string = EXPIRES_IN): Promise<string> {
  // Every access token gets a unique jti so logout can denylist THIS
  // token (and, via sid, every token of this device session) without
  // killing the user's other devices — see session-revocation.ts.
  // Callers re-issuing for the same session may pass the existing jti.
  const { jti, ...claims } = payload as SessionPayload
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(typeof jti === 'string' && jti ? jti : crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .setIssuer('swasth')
    .setSubject(String(payload.userId))
    .sign(getSecret())
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  const secret = getSecret() // throws in prod when misconfigured; not swallowed below
  try {
    const { payload } = await jwtVerify(token, secret, { issuer: 'swasth' })
    return payload as SessionPayload
  } catch {
    return null
  }
}

// Cookie helpers for Next.js Route Handlers (response cookies)
export function setAuthCookie(token: string, maxAgeSec: number = 7 * 24 * 60 * 60): string {
  // Returns Set-Cookie header value
  const flags = [
    `${TOKEN_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ]
  if (process.env.NODE_ENV === 'production') flags.push('Secure')
  return flags.join('; ')
}

export function clearAuthCookie(): string {
  return `${TOKEN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
}

export const TOKEN_COOKIE_NAME = TOKEN_COOKIE

// Generate 6-digit OTP
export function generateOtp(): string {
  return String(crypto.randomInt(100000, 1000000))
}

// Hash OTP for storage (less sensitive than passwords but still hashed)
export async function hashOtp(otp: string): Promise<string> {
  return bcrypt.hash(otp, 8)
}

export async function verifyOtp(otp: string, hash: string): Promise<boolean> {
  try {
    return bcrypt.compare(otp, hash)
  } catch {
    return false
  }
}

// Generate a random token (for password reset, referral codes, etc.)
export function generateToken(length: number = 16): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let out = ''
  for (let i = 0; i < length; i++) {
    out += chars[crypto.randomInt(chars.length)]
  }
  return out
}

// SHA-256 hash for storing password-reset tokens: only the hash is persisted,
// so a DB leak does not hand out usable reset links.
export function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}
