// Supabase client (browser + server-side compatible).
// Uses NEXT_PUBLIC_* env so it works in both client and server.
import { createClient, SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''

let _client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (_client) return _client
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase env vars missing. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env')
  }
  _client = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return _client
}

// Storage bucket names (created in Supabase dashboard)
export const BUCKETS = {
  PRESCRIPTIONS: 'prescriptions',
  LAB_REPORTS: 'lab-reports',
  PROFILE_IMAGES: 'profile-images',
  DOCTOR_DOCUMENTS: 'doctor-documents',
  PHARMACY_DOCUMENTS: 'pharmacy-documents',
} as const

// Upload a file to a bucket. Returns the public URL (or signed URL path).
// For MVP we use public buckets. For production, switch to signed URLs.
export async function uploadFile(
  bucket: string,
  path: string,
  file: Buffer | Blob | File,
  contentType: string
): Promise<{ path: string; url: string }> {
  const supabase = getSupabase()
  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType, upsert: false })
  if (error) {
    throw new Error(`Supabase upload failed: ${error.message}`)
  }
  // Get public URL (works if bucket is public; for private buckets use createSignedUrl)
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
