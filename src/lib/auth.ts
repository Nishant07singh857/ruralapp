// Real JWT-based auth using jose + bcryptjs.
// Issues HTTP-only cookies (swasth-token + swasth-session).
// Replaces the previous mock-session approach.

import { SignJWT, jwtVerify, JWTPayload } from 'jose'
import bcrypt from 'bcryptjs'

const SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'swasth-dev-jwt-secret-change-in-production-please-use-a-32-char-random-string'
)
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
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (!hash) return false
  // Allow legacy "demo" hashes from seed (no $2 prefix) — accept password "demo"
  if (hash === 'demo') return plain === 'demo'
  try {
    return bcrypt.compare(plain, hash)
  } catch {
    return false
  }
}

export async function signSession(payload: Omit<SessionPayload, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(EXPIRES_IN)
    .setIssuer('swasth')
    .setSubject(payload.userId)
    .sign(SECRET)
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET, { issuer: 'swasth' })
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
  return String(Math.floor(100000 + Math.random() * 900000))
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
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}
