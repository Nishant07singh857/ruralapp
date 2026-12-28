// Private object-storage abstraction with signed URLs (Worker E).
//
// Prescription/lab files are PHI: they must NEVER sit at a public URL
// (the old flow fell back to public/uploads/* and Supabase public URLs).
// Every read goes through a short-lived signed URL minted after an
// ownership check in the API route.
//
// Backends (STORAGE_PROVIDER env; auto-detected when unset):
//   s3       S3-compatible (AWS S3 / Cloudflare R2 / MinIO). Env:
//            S3_ENDPOINT (omit for AWS), S3_REGION, S3_ACCESS_KEY_ID,
//            S3_SECRET_ACCESS_KEY, S3_BUCKET (or S3_BUCKET_<NAME> per
//            logical bucket, e.g. S3_BUCKET_PRESCRIPTIONS). Presigned
//            PUT/GET via SigV4 — no SDK dependency.
//   supabase Existing Supabase buckets, but reads use createSignedUrl
//            (bucket MUST be private in the Supabase dashboard).
//            Env: NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
//            (preferred server-side) or the publishable key.
//   local    DEV ONLY. Writes under STORAGE_LOCAL_DIR (default
//            ./.private-uploads, outside public/) and reads are served
//            by the API route after HMAC-token + ownership checks.
//            FAILS CLOSED in production: putObject throws.
//
// Fail-closed rule: in production with no s3/supabase config, uploads
// error honestly instead of silently writing PHI to a public folder.

import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { mkdir, readFile, unlink, writeFile } from 'fs/promises'
import path from 'path'

export type StorageBackend = 's3' | 'supabase' | 'local'

export class StorageNotConfigured extends Error {
  readonly code = 'STORAGE_NOT_CONFIGURED'
  constructor(message = 'Private storage is not configured (set STORAGE_PROVIDER=s3|supabase with its env)') {
    super(message)
    this.name = 'StorageNotConfigured'
  }
}

export function storageBackend(): StorageBackend {
  const explicit = (process.env.STORAGE_PROVIDER || '').toLowerCase()
  if (explicit === 's3' || explicit === 'supabase' || explicit === 'local') return explicit
  if (process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY) return 's3'
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)) {
    return 'supabase'
  }
  return 'local'
}

function assertUsable(backend: StorageBackend): void {
  if (backend === 'local' && process.env.NODE_ENV === 'production') {
    throw new StorageNotConfigured(
      'Refusing local/public file storage for private uploads in production. Configure S3_* or Supabase storage env.',
    )
  }
  if (backend === 's3' && !(process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY)) {
    throw new StorageNotConfigured('STORAGE_PROVIDER=s3 but S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are unset')
  }
}

// ---------- S3 SigV4 presigning (no SDK) ----------
function s3Bucket(logicalBucket: string): string {
  const perBucket = process.env[`S3_BUCKET_${logicalBucket.toUpperCase().replace(/-/g, '_')}`]
  return perBucket || process.env.S3_BUCKET || logicalBucket
}

function presignS3(method: 'GET' | 'PUT' | 'DELETE', logicalBucket: string, key: string, expiresSec: number): string {
  const region = process.env.S3_REGION || 'auto'
  const endpoint = (process.env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`).replace(/\/$/, '')
  const bucket = s3Bucket(logicalBucket)
  const host = new URL(endpoint).host
  const canonicalUri = `/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const scope = `${dateStamp}/${region}/s3/aws4_request`
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${process.env.S3_ACCESS_KEY_ID}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSec),
    'X-Amz-SignedHeaders': 'host',
  })
  const canonicalQuery = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  const canonicalRequest = [method, canonicalUri, canonicalQuery, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')
  const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest()
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${process.env.S3_SECRET_ACCESS_KEY}`, dateStamp), region), 's3'), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  return `${endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`
}

// ---------- local (dev only) ----------
function localRoot(): string {
  return path.resolve(process.env.STORAGE_LOCAL_DIR || path.join(process.cwd(), '.private-uploads'))
}

function localPath(bucket: string, key: string): string {
  const root = localRoot()
  const resolved = path.resolve(root, bucket, key)
  if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid storage key')
  return resolved
}

function localToken(bucket: string, key: string, exp: number): string {
  const secret = process.env.STORAGE_SIGNING_SECRET || process.env.JWT_SECRET
  if (!secret) throw new StorageNotConfigured('STORAGE_SIGNING_SECRET (or JWT_SECRET) required to sign local storage URLs')
  return createHmac('sha256', secret).update(`${bucket}/${key}.${exp}`).digest('base64url')
}

/** Verify a local signed-read token (used by the uploads GET route). */
export function verifyLocalReadToken(bucket: string, key: string, exp: number, token: string): boolean {
  if (!exp || exp * 1000 < Date.now() || !token) return false
  try {
    const expected = Buffer.from(localToken(bucket, key, exp))
    const actual = Buffer.from(token)
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

export async function readLocalObject(bucket: string, key: string): Promise<Buffer> {
  return readFile(localPath(bucket, key))
}

// ---------- public API ----------
export interface PutResult {
  backend: StorageBackend
  bucket: string
  /** Object key, e.g. "<userId>/<file>". Store THIS, not a URL. */
  path: string
  /** Short-lived signed read URL (never a permanent public URL). */
  signedUrl: string
  signedUrlExpiresAt: string
}

export async function putPrivateObject(input: {
  bucket: string
  key: string
  body: Buffer
  contentType: string
  signedUrlTtlSec?: number
}): Promise<PutResult> {
  const backend = storageBackend()
  assertUsable(backend)
  const ttl = input.signedUrlTtlSec ?? 300

  if (backend === 's3') {
    const putUrl = presignS3('PUT', input.bucket, input.key, 300)
    const res = await fetch(putUrl, {
      method: 'PUT',
      headers: { 'Content-Type': input.contentType },
      body: new Uint8Array(input.body),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`S3 upload failed (${res.status})`)
  } else if (backend === 'supabase') {
    const { uploadFile } = await import('@/lib/supabase')
    await uploadFile(input.bucket, input.key, input.body, input.contentType)
  } else {
    const file = localPath(input.bucket, input.key)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, input.body)
  }

  return {
    backend,
    bucket: input.bucket,
    path: input.key,
    signedUrl: await getSignedReadUrl(input.bucket, input.key, ttl),
    signedUrlExpiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  }
}

/** Mint a short-lived signed read URL. Caller MUST check ownership first. */
export async function getSignedReadUrl(bucket: string, key: string, ttlSec = 300): Promise<string> {
  const backend = storageBackend()
  assertUsable(backend)
  if (backend === 's3') return presignS3('GET', bucket, key, ttlSec)
  if (backend === 'supabase') {
    const { getSignedUrl } = await import('@/lib/supabase')
    return getSignedUrl(bucket, key, ttlSec)
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSec
  const q = new URLSearchParams({ bucket, path: key, exp: String(exp), token: localToken(bucket, key, exp), download: '1' })
  return `/api/v1/uploads/prescription?${q.toString()}`
}

/**
 * Delete a private object (DPDP erasure storage-purge worker).
 * Idempotent: an already-missing object is success, so worker retries
 * after a crash between delete and queue-marking are safe. Throws on
 * real failure / unconfigured storage — the caller keeps the purge
 * queued and visible, never silently drops it.
 */
export async function deletePrivateObject(bucket: string, key: string): Promise<void> {
  const backend = storageBackend()
  assertUsable(backend)
  if (backend === 's3') {
    const res = await fetch(presignS3('DELETE', bucket, key, 300), {
      method: 'DELETE',
      signal: AbortSignal.timeout(30_000),
    })
    // S3 DELETE is idempotent (204 even when absent); 404 tolerated too.
    if (!res.ok && res.status !== 404) throw new Error(`S3 delete failed (${res.status})`)
    return
  }
  if (backend === 'supabase') {
    const { deleteFile } = await import('@/lib/supabase')
    await deleteFile(bucket, key)
    return
  }
  try {
    await unlink(localPath(bucket, key))
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e
  }
}

/**
 * Upload a PUBLIC catalogue asset (medicine product photo) to object
 * storage and return its permanent public URL. Never use for PHI.
 * Previously medicine photos were written to public/generated on the
 * server's local disk and vanished on every Render restart/redeploy.
 * Fails closed in production with no s3/supabase config (local backend
 * is dev-only, same rule as private storage).
 */
export async function putPublicObject(input: {
  bucket: string
  key: string
  body: Buffer
  contentType: string
}): Promise<{ backend: StorageBackend; path: string; url: string }> {
  const backend = storageBackend()
  assertUsable(backend)
  if (backend === 's3') {
    const putUrl = presignS3('PUT', input.bucket, input.key, 300)
    const res = await fetch(putUrl, {
      method: 'PUT',
      headers: { 'Content-Type': input.contentType },
      body: new Uint8Array(input.body),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`S3 upload failed (${res.status})`)
    const region = process.env.S3_REGION || 'auto'
    const endpoint = (process.env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`).replace(/\/$/, '')
    const publicBase = (process.env.S3_PUBLIC_BASE_URL || `${endpoint}/${s3Bucket(input.bucket)}`).replace(/\/$/, '')
    return { backend, path: input.key, url: `${publicBase}/${input.key.split('/').map(encodeURIComponent).join('/')}` }
  }
  if (backend === 'supabase') {
    const { uploadFile } = await import('@/lib/supabase')
    const r = await uploadFile(input.bucket, input.key, input.body, input.contentType, { publicBucket: true })
    return { backend, path: r.path, url: r.url }
  }
  const file = localPath(input.bucket, input.key)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, input.body)
  return { backend, path: input.key, url: `/generated/${input.bucket}/${input.key}` }
}
