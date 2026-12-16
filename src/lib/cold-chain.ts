// Cold-chain domain logic (180-day Partition B) — pure, client-safe,
// unit-tested. No DB import; routes persist via any-cast delegates until
// the integrator applies the schema proposal
// (~/workspace/ruralapp-180d-parts/B/schema-proposal.txt).
//
// Fail-closed rules (no fake evidence, no fake badges):
//  - A medicine/batch flagged requiresColdChain but missing a valid
//    storage range is a CONFIG ERROR: it cannot be dispatched with a
//    cold-chain claim and can never earn the patient badge.
//  - A stated storage range implies cold-chain handling even when the
//    flag was left false (range present = temperature-sensitive).
//  - The patient badge is shown ONLY when the full evidence chain is
//    present and clean: STORAGE + DISPATCH + HANDOVER checkpoints, each
//    in-range with a private photo reference, recordedBy and a sane
//    timestamp, in chronological order, storage reading fresh, and NO
//    excursion reading anywhere in the chain. A pharmacist RELEASE of a
//    quarantined batch permits dispensing on professional judgement but
//    does NOT restore the badge — the chain was broken and the badge
//    must not claim otherwise.
//  - Photo evidence is a private reference `private://cold-chain-evidence/<key>`
//    only; legacy/public URLs are never counted as evidence.

export const COLD_CHAIN_CHECKPOINTS = ['STORAGE', 'DISPATCH', 'HANDOVER'] as const
export type ColdChainCheckpoint = (typeof COLD_CHAIN_CHECKPOINTS)[number]

export const COLD_CHAIN_SOURCES = ['MANUAL', 'DEVICE'] as const
export type ColdChainSource = (typeof COLD_CHAIN_SOURCES)[number]

export const QUARANTINE_STATUSES = ['OK', 'QUARANTINED', 'RELEASED', 'DISCARDED'] as const
export type QuarantineStatus = (typeof QUARANTINE_STATUSES)[number]

/** Plausible sensor/manual-entry bounds; outside = invalid entry, not an excursion. */
export const TEMP_PLAUSIBLE_MIN_C = -40
export const TEMP_PLAUSIBLE_MAX_C = 60
/** Storage ranges outside this are catalogue errors (e.g. Fahrenheit typed as C). */
export const STORAGE_RANGE_MIN_C = -80
export const STORAGE_RANGE_MAX_C = 40
/** Clock-skew allowance for recordedAt from devices. */
export const RECORDED_AT_FUTURE_TOLERANCE_MS = 5 * 60 * 1000
/** Default max age of the STORAGE reading at dispatch time. */
export const DEFAULT_STORAGE_FRESHNESS_HOURS = 12

export interface ColdChainFields {
  requiresColdChain?: boolean | null
  storageMinC?: number | null
  storageMaxC?: number | null
}

export interface ColdChainRequirement {
  required: boolean
  /** Valid range when configured; null otherwise. */
  minC: number | null
  maxC: number | null
  /** 'batch' | 'medicine' | null — where the effective range came from. */
  rangeSource: 'batch' | 'medicine' | null
  /** Non-null when required but misconfigured; blocks dispatch + badge. */
  configError: string | null
}

function validRange(f: ColdChainFields | null | undefined): { minC: number; maxC: number } | null {
  if (!f) return null
  const { storageMinC: minC, storageMaxC: maxC } = f
  if (typeof minC !== 'number' || typeof maxC !== 'number') return null
  if (!Number.isFinite(minC) || !Number.isFinite(maxC)) return null
  if (minC >= maxC) return null
  if (minC < STORAGE_RANGE_MIN_C || maxC > STORAGE_RANGE_MAX_C) return null
  return { minC, maxC }
}

function hasPartialRange(f: ColdChainFields | null | undefined): boolean {
  if (!f) return false
  const hasMin = typeof f.storageMinC === 'number' && Number.isFinite(f.storageMinC)
  const hasMax = typeof f.storageMaxC === 'number' && Number.isFinite(f.storageMaxC)
  return hasMin !== hasMax || (hasMin && hasMax && !validRange(f))
}

/**
 * Effective cold-chain requirement for a medicine, with batch-level
 * override (a batch may carry a tighter range than the catalogue entry;
 * batch range wins when valid, batch flag can only add requirement).
 */
export function coldChainRequirement(
  medicine: ColdChainFields | null | undefined,
  batch?: ColdChainFields | null,
): ColdChainRequirement {
  const batchRange = validRange(batch)
  const medRange = validRange(medicine)
  const range = batchRange ?? medRange
  const rangeSource = batchRange ? 'batch' : medRange ? 'medicine' : null
  const flagged = medicine?.requiresColdChain === true || batch?.requiresColdChain === true
  const required = flagged || range !== null || hasPartialRange(medicine) || hasPartialRange(batch)

  let configError: string | null = null
  if (required && !range) {
    configError =
      'Cold-chain medicine has no valid storage range (storageMinC/storageMaxC) — ' +
      'set the labelled range before dispatch'
  }
  return {
    required,
    minC: range?.minC ?? null,
    maxC: range?.maxC ?? null,
    rangeSource,
    configError,
  }
}

// ---------- Temperature readings / excursions ----------

export type ReadingAssessment =
  | 'IN_RANGE'
  | 'EXCURSION_HIGH'
  | 'EXCURSION_LOW'
  | 'INVALID_READING'
  | 'UNKNOWN_RANGE'

export interface TempReading {
  tempC: number
  recordedAt: Date | string
  recordedBy?: string | null
  source?: string | null
  checkpoint?: string | null
  photoRef?: string | null
}

export function assessReading(args: {
  tempC: unknown
  minC: number | null
  maxC: number | null
  recordedAt?: Date | string | null
  now?: Date
}): { assessment: ReadingAssessment; deviationC: number | null; reason: string | null } {
  const tempC = typeof args.tempC === 'number' ? args.tempC : Number(args.tempC)
  if (!Number.isFinite(tempC) || tempC < TEMP_PLAUSIBLE_MIN_C || tempC > TEMP_PLAUSIBLE_MAX_C) {
    return {
      assessment: 'INVALID_READING',
      deviationC: null,
      reason: `Temperature must be a number between ${TEMP_PLAUSIBLE_MIN_C}°C and ${TEMP_PLAUSIBLE_MAX_C}°C`,
    }
  }
  if (args.recordedAt != null) {
    const at = new Date(args.recordedAt)
    if (Number.isNaN(at.getTime())) {
      return { assessment: 'INVALID_READING', deviationC: null, reason: 'recordedAt is not a valid time' }
    }
    const now = args.now ?? new Date()
    if (at.getTime() > now.getTime() + RECORDED_AT_FUTURE_TOLERANCE_MS) {
      return { assessment: 'INVALID_READING', deviationC: null, reason: 'recordedAt is in the future' }
    }
  }
  if (args.minC == null || args.maxC == null) {
    return { assessment: 'UNKNOWN_RANGE', deviationC: null, reason: 'No valid storage range configured' }
  }
  if (tempC > args.maxC) {
    return { assessment: 'EXCURSION_HIGH', deviationC: round1(tempC - args.maxC), reason: null }
  }
  if (tempC < args.minC) {
    return { assessment: 'EXCURSION_LOW', deviationC: round1(args.minC - tempC), reason: null }
  }
  return { assessment: 'IN_RANGE', deviationC: 0, reason: null }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export type ExcursionSeverity = 'NONE' | 'MINOR' | 'MAJOR' | 'CRITICAL'

export interface ExcursionSummary {
  hasExcursion: boolean
  excursionCount: number
  maxDeviationC: number
  /** Longest continuous out-of-range episode, minutes (to next in-range
   *  reading, or to `now` when still out of range). */
  longestEpisodeMinutes: number
  severity: ExcursionSeverity
  /** True when the latest valid reading is out of range. */
  currentlyOutOfRange: boolean
}

/**
 * Summarise a reading series against a range. Severity ladder:
 * CRITICAL deviation >=5°C or episode >=240min; MAJOR >=2°C or >=60min;
 * otherwise MINOR. Invalid readings are ignored for severity but do not
 * clear an episode (only an in-range reading ends one).
 */
export function evaluateExcursions(
  readings: TempReading[],
  range: { minC: number | null; maxC: number | null },
  now: Date = new Date(),
): ExcursionSummary {
  const sorted = [...(readings || [])]
    .map((r) => ({ r, at: new Date(r.recordedAt).getTime() }))
    .filter((x) => !Number.isNaN(x.at))
    .sort((a, b) => a.at - b.at)

  let excursionCount = 0
  let maxDeviationC = 0
  let longestEpisodeMinutes = 0
  let episodeStart: number | null = null
  let currentlyOutOfRange = false

  for (const { r, at } of sorted) {
    const { assessment, deviationC } = assessReading({
      tempC: r.tempC, minC: range.minC, maxC: range.maxC, recordedAt: r.recordedAt, now,
    })
    if (assessment === 'EXCURSION_HIGH' || assessment === 'EXCURSION_LOW') {
      excursionCount += 1
      maxDeviationC = Math.max(maxDeviationC, deviationC ?? 0)
      if (episodeStart == null) episodeStart = at
      currentlyOutOfRange = true
    } else if (assessment === 'IN_RANGE') {
      if (episodeStart != null) {
        longestEpisodeMinutes = Math.max(longestEpisodeMinutes, (at - episodeStart) / 60000)
        episodeStart = null
      }
      currentlyOutOfRange = false
    }
    // INVALID_READING / UNKNOWN_RANGE: neither starts nor ends an episode.
  }
  if (episodeStart != null) {
    longestEpisodeMinutes = Math.max(longestEpisodeMinutes, (now.getTime() - episodeStart) / 60000)
  }
  longestEpisodeMinutes = Math.round(longestEpisodeMinutes)

  const severity: ExcursionSeverity =
    excursionCount === 0
      ? 'NONE'
      : maxDeviationC >= 5 || longestEpisodeMinutes >= 240
        ? 'CRITICAL'
        : maxDeviationC >= 2 || longestEpisodeMinutes >= 60
          ? 'MAJOR'
          : 'MINOR'

  return {
    hasExcursion: excursionCount > 0,
    excursionCount,
    maxDeviationC: round1(maxDeviationC),
    longestEpisodeMinutes,
    severity,
    currentlyOutOfRange,
  }
}

// ---------- Quarantine workflow ----------
//
// OK -> QUARANTINED (excursion detected: system, pharmacist or admin)
// QUARANTINED -> RELEASED (pharmacist of the owning pharmacy only,
//   rationale required, latest reading back in range)
// QUARANTINED -> DISCARDED (pharmacist only, rationale required)
// RELEASED -> QUARANTINED (a new excursion re-quarantines)
// DISCARDED is terminal. RELEASED stock may be dispensed but, per the
// badge rule above, never earns the patient cold-chain badge.

export type QuarantineActor = 'system' | 'pharmacist' | 'admin' | 'delivery' | 'patient'

export function quarantineTransitionBlockReason(args: {
  from: string
  to: string
  actor: QuarantineActor
  rationale?: string | null
  /** Latest reading assessment, required for RELEASED. */
  latestAssessment?: ReadingAssessment | null
}): string | null {
  const { from, to, actor } = args
  if (!(QUARANTINE_STATUSES as readonly string[]).includes(from)) return `Unknown quarantine status: ${from}`
  if (!(QUARANTINE_STATUSES as readonly string[]).includes(to)) return `Unknown quarantine status: ${to}`
  if (from === to) return `Already ${to}`
  if (from === 'DISCARDED') return 'Discarded stock cannot change state'

  if (to === 'QUARANTINED') {
    if (from !== 'OK' && from !== 'RELEASED') return `Cannot quarantine from ${from}`
    if (actor === 'patient' || actor === 'delivery') return 'Only pharmacy staff or the system can quarantine stock'
    return null
  }
  if (to === 'RELEASED' || to === 'DISCARDED') {
    if (from !== 'QUARANTINED') return `Only quarantined stock can be ${to.toLowerCase()}`
    if (actor !== 'pharmacist') {
      return 'Only a pharmacist of the owning pharmacy can release or discard quarantined stock'
    }
    if (!(args.rationale || '').trim()) return 'A rationale is required for the pharmacist decision'
    if (to === 'RELEASED' && args.latestAssessment !== 'IN_RANGE') {
      return 'Cannot release: latest temperature reading is not back in range'
    }
    return null
  }
  return `Cannot transition from ${from} to ${to}`
}

/** Dispensing/dispatch is blocked while quarantined or discarded. */
export function quarantineBlocksDispatch(status: string | null | undefined): boolean {
  return status === 'QUARANTINED' || status === 'DISCARDED'
}

// ---------- Evidence chain + patient badge ----------

export const COLD_CHAIN_EVIDENCE_BUCKET = 'cold-chain-evidence'
const EVIDENCE_REF_PREFIX = `private://${COLD_CHAIN_EVIDENCE_BUCKET}/`

export function makeEvidenceRef(objectKey: string): string {
  return EVIDENCE_REF_PREFIX + objectKey.replace(/^\/+/, '')
}

/**
 * Strict evidence-ref shape: exactly the keys coldChainEvidenceObjectKey
 * mints — `evidence/<scopeId>/<file>.<jpg|png|webp>` under the private
 * bucket. An arbitrary `private://cold-chain-evidence/<anything>` key
 * (another order's photo, a temp-log photo, a made-up path) is NOT
 * evidence and never counts toward the badge.
 */
const EVIDENCE_KEY_RE = /^evidence\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\.(jpg|png|webp)$/

export function isPrivateEvidenceRef(ref: string | null | undefined): boolean {
  const value = (ref || '').trim()
  if (!value.startsWith(EVIDENCE_REF_PREFIX)) return false
  return EVIDENCE_KEY_RE.test(value.slice(EVIDENCE_REF_PREFIX.length))
}

/**
 * Evidence ref bound to one scope (the order id for checkpoint evidence;
 * temp-log photos are scoped to the pharmacy and therefore can never
 * satisfy an order's badge). Scope is sanitised the same way the key
 * minter sanitises it.
 */
export function isEvidenceRefForScope(
  ref: string | null | undefined,
  scopeId: string | null | undefined,
): boolean {
  if (!scopeId || !isPrivateEvidenceRef(ref)) return false
  const key = (ref as string).trim().slice(EVIDENCE_REF_PREFIX.length)
  const match = EVIDENCE_KEY_RE.exec(key)
  return !!match && match[1] === scopeId.replace(/[^A-Za-z0-9_-]/g, '')
}

export function coldChainEvidenceObjectKey(scopeId: string, ext: string, randomPart: string): string {
  const safeScope = scopeId.replace(/[^A-Za-z0-9_-]/g, '')
  const safeExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const safeRand = randomPart.replace(/[^A-Za-z0-9_-]/g, '')
  return `evidence/${safeScope}/${safeRand}.${safeExt}`
}

export const COLD_CHAIN_PHOTO_MAX_BYTES = 8 * 1024 * 1024

/** Image-only magic-byte sniff for evidence photos (no PDF, no SVG). */
export function sniffEvidencePhoto(bytes: Uint8Array): { ext: string; contentType: string } | null {
  const startsWith = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b)
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { ext: 'png', contentType: 'image/png' }
  if (startsWith([0xff, 0xd8, 0xff])) return { ext: 'jpg', contentType: 'image/jpeg' }
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8))
    return { ext: 'webp', contentType: 'image/webp' }
  return null
}

export interface EvidenceEntry extends TempReading {
  checkpoint: string
  /** Owning order when known; a mismatch with the evaluated order fails. */
  orderId?: string | null
}

export interface EvidenceChainResult {
  required: boolean
  /** True only when every checkpoint is present and clean. */
  complete: boolean
  /** Patient-visible badge. Identical to `complete` today — kept as a
   *  separate field so UI gates on the claim, not the mechanics. */
  badge: boolean
  missingCheckpoints: ColdChainCheckpoint[]
  /** Client-safe reasons the chain is incomplete (empty when complete
   *  or when cold chain is not required). */
  reasons: string[]
  excursions: ExcursionSummary
}

/**
 * Evaluate the order evidence chain. `entries` should include ALL temp
 * readings tied to the order (checkpoints + temp logs) so an excursion
 * logged anywhere breaks the badge. Latest entry per checkpoint counts
 * for presence, but any excursion entry anywhere fails the chain.
 */
export function evaluateEvidenceChain(args: {
  requirement: ColdChainRequirement
  entries: EvidenceEntry[]
  quarantineStatus?: string | null
  now?: Date
  storageFreshnessHours?: number
  /**
   * Order the badge is for. When given (the order route always gives it),
   * every checkpoint photo must be evidence minted for THIS order —
   * another order's / a pharmacy temp-log's photo never counts.
   */
  orderId?: string
}): EvidenceChainResult {
  const now = args.now ?? new Date()
  const { requirement } = args
  const entries = args.entries || []
  const excursions = evaluateExcursions(entries, requirement, now)

  if (!requirement.required) {
    return { required: false, complete: false, badge: false, missingCheckpoints: [], reasons: [], excursions }
  }

  const reasons: string[] = []
  const missing: ColdChainCheckpoint[] = []
  if (requirement.configError) reasons.push(requirement.configError)
  if (quarantineBlocksDispatch(args.quarantineStatus)) {
    reasons.push(`Stock is ${args.quarantineStatus} — cold chain cannot be claimed`)
  } else if (args.quarantineStatus === 'RELEASED') {
    reasons.push('A temperature excursion occurred and was pharmacist-released — no cold-chain badge')
  }
  if (excursions.hasExcursion) {
    reasons.push(
      `Temperature excursion recorded (${excursions.excursionCount} reading(s), ` +
        `max deviation ${excursions.maxDeviationC}°C) — cold chain cannot be claimed`,
    )
  }

  const latestByCheckpoint = new Map<ColdChainCheckpoint, EvidenceEntry>()
  for (const entry of entries) {
    if (!(COLD_CHAIN_CHECKPOINTS as readonly string[]).includes(entry.checkpoint)) continue
    const cp = entry.checkpoint as ColdChainCheckpoint
    const prev = latestByCheckpoint.get(cp)
    if (!prev || new Date(entry.recordedAt).getTime() >= new Date(prev.recordedAt).getTime()) {
      latestByCheckpoint.set(cp, entry)
    }
  }

  for (const cp of COLD_CHAIN_CHECKPOINTS) {
    const entry = latestByCheckpoint.get(cp)
    if (!entry) {
      missing.push(cp)
      continue
    }
    const { assessment, reason } = assessReading({
      tempC: entry.tempC, minC: requirement.minC, maxC: requirement.maxC,
      recordedAt: entry.recordedAt, now,
    })
    if (assessment !== 'IN_RANGE') {
      reasons.push(`${cp} reading is not in range (${reason || assessment})`)
    }
    if (args.orderId) {
      if (entry.orderId && entry.orderId !== args.orderId) {
        reasons.push(`${cp} evidence belongs to a different order`)
      }
      if (!isEvidenceRefForScope(entry.photoRef, args.orderId)) {
        reasons.push(`${cp} evidence photo is missing or not bound to this order`)
      }
    } else if (!isPrivateEvidenceRef(entry.photoRef)) {
      reasons.push(`${cp} evidence photo is missing or not privately stored`)
    }
    if (!(entry.recordedBy || '').trim()) {
      reasons.push(`${cp} evidence has no recordedBy`)
    }
    if (!(COLD_CHAIN_SOURCES as readonly string[]).includes(entry.source || '')) {
      reasons.push(`${cp} evidence source must be MANUAL or DEVICE`)
    }
  }
  if (missing.length) reasons.push(`Missing evidence checkpoint(s): ${missing.join(', ')}`)

  // Chronology + storage freshness (only when the pieces exist).
  const at = (cp: ColdChainCheckpoint) => {
    const e = latestByCheckpoint.get(cp)
    return e ? new Date(e.recordedAt).getTime() : null
  }
  const storageAt = at('STORAGE')
  const dispatchAt = at('DISPATCH')
  const handoverAt = at('HANDOVER')
  if (storageAt != null && dispatchAt != null) {
    if (storageAt > dispatchAt) reasons.push('STORAGE evidence is after DISPATCH — chain out of order')
    const freshnessMs = (args.storageFreshnessHours ?? DEFAULT_STORAGE_FRESHNESS_HOURS) * 3600_000
    if (dispatchAt - storageAt > freshnessMs) {
      reasons.push('STORAGE reading is stale at dispatch — re-log storage temperature')
    }
  }
  if (dispatchAt != null && handoverAt != null && handoverAt < dispatchAt) {
    reasons.push('HANDOVER evidence is before DISPATCH — chain out of order')
  }

  const complete = reasons.length === 0 && missing.length === 0
  return { required: true, complete, badge: complete, missingCheckpoints: missing, reasons, excursions }
}

/**
 * Order-level requirement from its items: required when any item is;
 * the parcel must satisfy every item, so the effective range is the
 * intersection (highest min, lowest max). An empty intersection is a
 * config error — those items cannot travel in one parcel.
 */
export function orderColdChainRequirement(
  items: Array<{ medicine?: ColdChainFields | null; batch?: ColdChainFields | null }>,
): ColdChainRequirement {
  const reqs = (items || []).map((i) => coldChainRequirement(i.medicine, i.batch))
  const required = reqs.filter((r) => r.required)
  if (!required.length) {
    return { required: false, minC: null, maxC: null, rangeSource: null, configError: null }
  }
  const configError = required.find((r) => r.configError)?.configError ?? null
  if (configError) {
    return { required: true, minC: null, maxC: null, rangeSource: null, configError }
  }
  const minC = Math.max(...required.map((r) => r.minC as number))
  const maxC = Math.min(...required.map((r) => r.maxC as number))
  if (minC >= maxC) {
    return {
      required: true, minC: null, maxC: null, rangeSource: null,
      configError: 'Cold-chain items have incompatible storage ranges — split the parcel',
    }
  }
  return { required: true, minC, maxC, rangeSource: 'medicine', configError: null }
}

/**
 * Aggregate dispatch gate for an order's items. Returns null when every
 * cold-chain item may dispatch; otherwise the first blocking reason.
 * Non-cold-chain items never block. Quarantined/discarded stock and
 * config errors block; a missing DISPATCH checkpoint blocks only when
 * `requireDispatchEvidence` is set (the dispatch route enforces it).
 */
export function coldChainDispatchBlockReason(
  items: Array<{
    name?: string | null
    requirement: ColdChainRequirement
    quarantineStatus?: string | null
    hasDispatchEvidence?: boolean
  }>,
  opts: { requireDispatchEvidence?: boolean } = {},
): string | null {
  for (const item of items || []) {
    if (!item.requirement.required) continue
    const name = item.name || 'medicine'
    if (item.requirement.configError) return `${name}: ${item.requirement.configError}`
    if (quarantineBlocksDispatch(item.quarantineStatus)) {
      return `${name} is ${item.quarantineStatus} and cannot be dispatched`
    }
    if (opts.requireDispatchEvidence && !item.hasDispatchEvidence) {
      return `${name} needs DISPATCH cold-chain evidence (temperature + photo) before dispatch`
    }
  }
  return null
}
