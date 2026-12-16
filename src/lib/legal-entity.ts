// Legal entity / grievance-officer publication state (report item 24).
//
// These details were previously INVENTED in the legal copy (fake
// *@swasth.in mailboxes, a Bengaluru postal/arbitration address) with no
// real entity behind them. They are now OWNER-TO-FILL: the owner sets
// the NEXT_PUBLIC_LEGAL_* env vars (or edits the defaults below) with
// the real registered entity before launch, and every legal surface
// shows an honest "to be published" placeholder until then — never a
// fake name, GSTIN, address, or officer.
//
// NEXT_PUBLIC_ because legal pages render client-side; these are public
// publication details by design (they must be published to users).

export interface LegalEntityDetails {
  entityName: string | null
  registeredAddress: string | null
  gstin: string | null
  grievanceOfficerName: string | null
  grievanceOfficerEmail: string | null
  /** True only when every field the owner must publish is present. */
  configured: boolean
  /** Field keys still OWNER-TO-FILL, for ops visibility. */
  missing: string[]
}

function clean(v: string | undefined): string | null {
  const t = v?.trim()
  return t ? t : null
}

export function legalEntityDetails(
  env: Record<string, string | undefined> = process.env,
): LegalEntityDetails {
  const fields = {
    entityName: clean(env.NEXT_PUBLIC_LEGAL_ENTITY_NAME),
    registeredAddress: clean(env.NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS),
    gstin: clean(env.NEXT_PUBLIC_LEGAL_GSTIN),
    grievanceOfficerName: clean(env.NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME),
    grievanceOfficerEmail: clean(env.NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_EMAIL),
  }
  const missing = Object.entries(fields)
    .filter(([, v]) => !v)
    .map(([k]) => k)
  return { ...fields, configured: missing.length === 0, missing }
}
