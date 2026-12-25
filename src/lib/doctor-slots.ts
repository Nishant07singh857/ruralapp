// Doctor availability from published clinic schedules (P2 honesty fix).
//
// The slots endpoint used to invent a 9:00–17:30 grid for every doctor
// and serve it as real availability. Availability now comes ONLY from
// DoctorClinicSchedule rows (doctor → active DoctorClinic → active
// schedule). No published schedule = no slots: the API returns an
// explicit NOT_PUBLISHED state and the booking UI says the clinic
// confirms timing, instead of showing fake times a patient can "book".
//
// Schedule times are clinic wall-clock in Asia/Kolkata (IST = UTC+5:30,
// no DST), so slot instants are computed against that fixed offset —
// never the server's local timezone.

export interface PublishedSchedule {
  dayOfWeek: number // 0=Sunday … 6=Saturday, IST calendar day
  startTime: string // "HH:MM" IST wall clock
  endTime: string // "HH:MM" IST wall clock, exclusive
  slotDurationMin: number
}

export interface BookedInterval {
  scheduledAt: Date
  durationMin: number
}

export interface DoctorSlot {
  time: string // "HH:MM" IST
  available: boolean
  iso: string // UTC instant of the IST wall-clock start
}

export interface DoctorSlotDay {
  date: string // YYYY-MM-DD (IST)
  dayLabel: string
  slots: DoctorSlot[]
}

const IST_OFFSET_MIN = 5 * 60 + 30
const MIN_SLOT_MIN = 5
const MAX_SLOT_MIN = 240
const MAX_SLOTS_PER_DAY = 96

function parseHm(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const hh = Number(m[1])
  const mm = Number(m[2])
  if (hh > 23 || mm > 59) return null
  return hh * 60 + mm
}

function fmtHm(minutes: number): string {
  const hh = Math.floor(minutes / 60)
  const mm = minutes % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

/** Valid, de-duplicated schedules only — malformed rows never invent time. */
export function validSchedules(rows: PublishedSchedule[]): Required<PublishedSchedule>[] {
  const seen = new Set<string>()
  const out: Required<PublishedSchedule>[] = []
  for (const row of rows) {
    const start = parseHm(row.startTime)
    const end = parseHm(row.endTime)
    const duration = Math.floor(row.slotDurationMin)
    if (start === null || end === null || end <= start) continue
    if (!Number.isInteger(row.dayOfWeek) || row.dayOfWeek < 0 || row.dayOfWeek > 6) continue
    if (duration < MIN_SLOT_MIN || duration > MAX_SLOT_MIN) continue
    const key = `${row.dayOfWeek}|${start}|${end}|${duration}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      dayOfWeek: row.dayOfWeek,
      startTime: fmtHm(start),
      endTime: fmtHm(end),
      slotDurationMin: duration,
    })
  }
  return out
}

/** IST calendar parts for an instant. */
function istParts(instant: Date): { year: number; month: number; day: number } {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MIN * 60_000)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  }
}

/** UTC instant for an IST wall-clock date + minutes-from-midnight. */
function istInstant(year: number, month: number, day: number, minutes: number): Date {
  return new Date(Date.UTC(year, month, day, 0, minutes - IST_OFFSET_MIN))
}

/**
 * Build the next `days` IST calendar days (starting today) of slots from
 * published schedules. Past slots and slots overlapping an active booking
 * are marked unavailable; days with no published schedule are omitted.
 * Returns [] when nothing is published — callers must surface that as an
 * explicit unavailable state, never substitute a default grid.
 */
export function buildDoctorSlotDays(
  rows: PublishedSchedule[],
  booked: BookedInterval[],
  now: Date = new Date(),
  days = 7,
): DoctorSlotDay[] {
  const schedules = validSchedules(rows)
  if (schedules.length === 0) return []
  const byDow = new Map<number, Required<PublishedSchedule>[]>()
  for (const s of schedules) {
    const list = byDow.get(s.dayOfWeek) ?? []
    list.push(s)
    byDow.set(s.dayOfWeek, list)
  }

  const today = istParts(now)
  const out: DoctorSlotDay[] = []
  for (let offset = 0; offset < days; offset++) {
    // Date.UTC normalises month/year overflow for the IST calendar date.
    const cal = new Date(Date.UTC(today.year, today.month, today.day + offset))
    const year = cal.getUTCFullYear()
    const month = cal.getUTCMonth()
    const day = cal.getUTCDate()
    const dow = cal.getUTCDay()
    const daySchedules = byDow.get(dow)
    if (!daySchedules) continue

    const starts = new Map<number, number>() // startMinutes -> durationMin
    for (const s of daySchedules) {
      const start = parseHm(s.startTime)!
      const end = parseHm(s.endTime)!
      for (let t = start; t + s.slotDurationMin <= end; t += s.slotDurationMin) {
        if (!starts.has(t)) starts.set(t, s.slotDurationMin)
      }
    }

    const slots: DoctorSlot[] = [...starts.entries()]
      .sort((a, b) => a[0] - b[0])
      .slice(0, MAX_SLOTS_PER_DAY)
      .map(([startMin, durationMin]) => {
        const instant = istInstant(year, month, day, startMin)
        const slotEnd = instant.getTime() + durationMin * 60_000
        const overlapsBooking = booked.some((b) => {
          const bStart = b.scheduledAt.getTime()
          const bEnd = bStart + Math.max(1, b.durationMin) * 60_000
          return instant.getTime() < bEnd && bStart < slotEnd
        })
        return {
          time: fmtHm(startMin),
          available: instant.getTime() > now.getTime() && !overlapsBooking,
          iso: instant.toISOString(),
        }
      })
    if (slots.length === 0) continue
    out.push({
      date: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      dayLabel: cal.toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
      slots,
    })
  }
  return out
}

/**
 * True only when `instant` is exactly the start of a slot the doctor has
 * published (IST day-of-week + aligned start inside a schedule window).
 * Booking creation uses this so a direct API call cannot book a time the
 * clinic never offered.
 */
export function isPublishedSlotStart(rows: PublishedSchedule[], instant: Date): boolean {
  const schedules = validSchedules(rows)
  if (schedules.length === 0) return false
  const shifted = new Date(instant.getTime() + IST_OFFSET_MIN * 60_000)
  if (shifted.getUTCSeconds() !== 0 || shifted.getUTCMilliseconds() !== 0) return false
  const dow = shifted.getUTCDay()
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
  return schedules.some((s) => {
    if (s.dayOfWeek !== dow) return false
    const start = parseHm(s.startTime)!
    const end = parseHm(s.endTime)!
    return (
      minutes >= start &&
      minutes + s.slotDurationMin <= end &&
      (minutes - start) % s.slotDurationMin === 0
    )
  })
}
