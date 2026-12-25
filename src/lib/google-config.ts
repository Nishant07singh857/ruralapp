// Google login availability — pure env check shared by the API route
// and the auth page server components. Passing the result in the
// initial payload (fix round 4) means the login screen renders the
// real Google button — or the honest "not active yet" note — on
// first paint, instead of a bare checking box for ~5s while a
// client fetch asks the server what it already knew.
export function googleConfig(
  env: Record<string, string | undefined> = process.env,
): { clientId: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  if (!clientId || env.GOOGLE_LOGIN_ENABLED !== 'true') return null
  return { clientId }
}
