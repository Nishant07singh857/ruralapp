/**
 * Indian mobile display format: 5+5 grouping (98765 43210), with
 * +91 kept when present. Display/confirm surfaces only — never use
 * for tel: hrefs or API payloads, which keep the raw stored value.
 * Anything that is not a recognisable 10-digit Indian number is
 * returned trimmed and unchanged (landlines, international, junk).
 */
export function formatPhoneIN(phone: string | null | undefined): string {
  if (!phone) return ''
  const raw = phone.trim()
  const digits = raw.replace(/\D/g, '')
  const national =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits.length === 10
          ? digits
          : null
  // Indian mobiles start 6-9; anything else (landline with STD
  // code, short codes) is not a mobile — leave it as stored.
  if (!national || !/^[6-9]/.test(national)) return raw
  const grouped = `${national.slice(0, 5)} ${national.slice(5)}`
  return raw.startsWith('+') ? `+91 ${grouped}` : grouped
}
