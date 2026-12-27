// Supabase storage client — SERVER ONLY (imported by src/lib/storage.ts).
// Medical files (prescriptions/lab reports) are PHI: the publishable
// (anon) key must never be the credential that writes/reads them, or
// access depends entirely on bucket RLS policies being perfect.
// Production therefore REQUIRES SUPABASE_SERVICE_ROLE_KEY and fails
// closed without it; buckets must additionally be PRIVATE in the
// Supabase dashboard (reads go through short-lived signed URLs only).
import { createClient, SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''

let _client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (_client) return _client
  if (!supabaseUrl) {
    throw new Error('Supabase env missing. Set NEXT_PUBLIC_SUPABASE_URL in .env')
  }
  if (!serviceRoleKey && process.env.NODE_ENV === 'production') {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is required in production for private medical-file storage. ' +
      'Refusing to use the publishable (anon) key for PHI uploads/downloads.',
    )
  }
  const key = serviceRoleKey || publishableKey
  if (!key) {
    throw new Error('Supabase env missing. Set SUPABASE_SERVICE_ROLE_KEY (or publishable key for local dev) in .env')
  }
  _client = createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return _client
}

// Storage bucket names (created in Supabase dashboard)
export const BUCKETS = {
  PRESCRIPTIONS: 'prescriptions',
  LAB_REPORTS: 'lab-reports',
  PROFILE_IMAGES: 'profile-images',
  MEDICINE_IMAGES: 'medicine-images',
  DOCTOR_DOCUMENTS: 'doctor-documents',
  PHARMACY_DOCUMENTS: 'pharmacy-documents',
} as const

// Upload a file to a PRIVATE bucket. Never returns a public URL for
// PHI buckets; callers mint a signed URL via getSignedUrl after an
// ownership check. `publicUrl` is only populated for buckets the
// caller explicitly marks public (e.g. medicine catalogue photos).
export async function uploadFile(
  bucket: string,
  path: string,
  file: Buffer | Blob | File,
  contentType: string,
  opts?: { publicBucket?: boolean }
): Promise<{ path: string; url: string }> {
  const supabase = getSupabase()
  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType, upsert: false })
  if (error) {
    throw new Error(`Supabase upload failed: ${error.message}`)
  }
  if (!opts?.publicBucket) return { path: data.path, url: '' }
  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(data.path)
  return { path: data.path, url: pub.publicUrl }
}

// Create a signed URL for private bucket access (5 min expiry default).
export async function getSignedUrl(bucket: string, path: string, expiresInSec = 300): Promise<string> {
  const supabase = getSupabase()
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSec)
  if (error) throw new Error(`Supabase signed URL failed: ${error.message}`)
  return data.signedUrl
}

// Delete a file from a bucket.
export async function deleteFile(bucket: string, path: string): Promise<void> {
  const supabase = getSupabase()
  const { error } = await supabase.storage.from(bucket).remove([path])
  if (error) throw new Error(`Supabase delete failed: ${error.message}`)
}
