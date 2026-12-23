// Cron caller for the system tick endpoints (AI KAIN audit item 62).
//
// The endpoints exist and fail closed without the secret; this script is
// the caller a scheduler runs every 15 minutes. It decides which jobs
// are due at the current UTC time and POSTs each with the
// `x-cron-secret` header. All jobs are idempotent ticks, so a repeated
// or overlapping run is safe.
//
// Scheduler setup (pick ONE): see docs/CRON_SCHEDULE.md — a Render cron
// service (blueprint block in render.yaml, currently commented out), any
// external scheduler, or host crontab:
//   */15 * * * *  cd <repo> && node scripts/cron-tick.mjs
//
// Env (fail closed — missing config exits non-zero, nothing is called):
//   CRON_SECRET    required, must match the web service's CRON_SECRET
//   APP_BASE_URL   required, e.g. https://swasth-b1kz.onrender.com
//                  (http allowed only for localhost)
// Optional:
//   CRON_TICK_JOBS comma-separated job names to force-run regardless of
//                  schedule (manual catch-up / verification)
//
// Flags: --dry-run (print due jobs, call nothing),
//        --job <name> (run one job now, repeatable)
//
// Exit codes: 0 all due jobs 2xx · 1 a job failed · 2 config missing.

export const JOBS = [
  // Every tick (scheduler runs every 15 minutes).
  { name: 'support-escalations', path: '/api/v1/system/support-escalations', cadence: '15min' },
  { name: 'storage-purge', path: '/api/v1/system/storage-purge', cadence: '15min' },
  { name: 'payout-sync', path: '/api/v1/system/payout-sync', cadence: '15min' },
  // Notification retry outbox (audit item 60; endpoint asks for 1-5 min,
  // the 15-min tick bounds retry latency to <=15 min — see CRON_SCHEDULE.md).
  { name: 'notification-outbox', path: '/api/v1/system/notification-outbox', cadence: '15min' },
  // First tick of each hour.
  { name: 'refill-reminders', path: '/api/v1/system/refill-reminders', cadence: 'hourly' },
  // Daily, at the first tick of the named UTC hour (IST = UTC+5:30).
  { name: 'licences-expiring', path: '/api/v1/admin/licences/expiring', cadence: 'daily', utcHour: 3 }, // 08:30 IST
  { name: 'subscription-dunning', path: '/api/v1/system/subscription-dunning', cadence: 'daily', utcHour: 3 }, // 08:30 IST
  { name: 'cleanup', path: '/api/v1/system/cleanup', cadence: 'daily', utcHour: 19 }, // 00:30 IST
  // Weekly DRAFT settlement generation for the completed Mon-Sun IST
  // cycle: Monday 04:00 UTC = 09:30 IST (audit C-H06). DRAFT only —
  // approval/payout stay admin actions. Idempotent per pharmacy+cycle.
  { name: 'settlement-generation', path: '/api/v1/system/settlement-generation', cadence: 'weekly', utcDay: 1, utcHour: 4 },
]

/** Jobs due at `date` when the scheduler ticks every 15 minutes. */
export function dueJobs(date = new Date()) {
  const minute = date.getUTCMinutes()
  const hour = date.getUTCHours()
  return JOBS.filter((job) => {
    if (job.cadence === '15min') return true
    if (job.cadence === 'hourly') return minute < 15
    if (job.cadence === 'daily') return hour === job.utcHour && minute < 15
    if (job.cadence === 'weekly') return date.getUTCDay() === job.utcDay && hour === job.utcHour && minute < 15
    return false
  })
}

export function validateConfig(env = process.env) {
  const secret = env.CRON_SECRET?.trim()
  if (!secret) return { ok: false, error: 'CRON_SECRET is not set — refusing to call cron endpoints (fail closed)' }
  const base = (env.APP_BASE_URL || env.CRON_BASE_URL || '').trim().replace(/\/+$/, '')
  if (!base) return { ok: false, error: 'APP_BASE_URL is not set — refusing to guess the target host (fail closed)' }
  let url
  try {
    url = new URL(base)
  } catch {
    return { ok: false, error: `APP_BASE_URL is not a valid URL: ${base}` }
  }
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !isLocal) {
    return { ok: false, error: 'APP_BASE_URL must be https (the cron secret must never travel over plain http)' }
  }
  return { ok: true, secret, base }
}

async function runJob(job, { base, secret, fetchImpl = fetch }) {
  const started = Date.now()
  try {
    const res = await fetchImpl(`${base}${job.path}`, {
      method: 'POST',
      headers: { 'x-cron-secret': secret, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(60_000),
    })
    const text = await res.text().catch(() => '')
    const ok = res.status >= 200 && res.status < 300
    console.log(
      JSON.stringify({
        event: 'cron-tick', job: job.name, status: res.status, ok,
        ms: Date.now() - started, body: text.slice(0, 300),
      }),
    )
    return ok
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'cron-tick', job: job.name, ok: false,
        ms: Date.now() - started, error: err instanceof Error ? err.message : String(err),
      }),
    )
    return false
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const dryRun = argv.includes('--dry-run')
  const forced = []
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--job' && argv[i + 1]) forced.push(argv[i + 1])
  }
  if (env.CRON_TICK_JOBS) {
    forced.push(...env.CRON_TICK_JOBS.split(',').map((s) => s.trim()).filter(Boolean))
  }
  let jobs
  if (forced.length) {
    jobs = JOBS.filter((j) => forced.includes(j.name))
    const unknown = forced.filter((n) => !JOBS.some((j) => j.name === n))
    if (unknown.length) {
      console.error(`unknown job(s): ${unknown.join(', ')} — known: ${JOBS.map((j) => j.name).join(', ')}`)
      return 2
    }
  } else {
    jobs = dueJobs(new Date())
  }
  if (dryRun) {
    console.log(JSON.stringify({ event: 'cron-tick', dryRun: true, due: jobs.map((j) => j.name) }))
    return 0
  }
  const config = validateConfig(env)
  if (!config.ok) {
    console.error(config.error)
    return 2
  }
  let allOk = true
  for (const job of jobs) {
    // Sequential on purpose: one tick must not stampede the free-tier
    // web service with parallel housekeeping jobs.
    if (!(await runJob(job, config))) allOk = false
  }
  return allOk ? 0 : 1
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  main().then((code) => process.exit(code))
}
