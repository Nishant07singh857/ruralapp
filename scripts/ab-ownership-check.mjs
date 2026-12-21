#!/usr/bin/env node
// Two-user A/B ownership check over real HTTP (audit item 22).
//
// Against a LOCAL/staging server seeded with:
//   user-a / a@abtest.local (PATIENT) owning order `order-a` + notification `notif-a`
//   user-b / b@abtest.local (PATIENT) owning notification `notif-b`
// (seed SQL + drill record: docs/DR_RUNBOOK.md § Restore drill 2026-12-21)
//
// Usage: AB_BASE_URL=http://127.0.0.1:3100 AB_PASSWORD='...' node scripts/ab-ownership-check.mjs
// Exits non-zero on the first failed assertion. Never point at production:
// it logs in with test accounts.
const BASE = process.env.AB_BASE_URL || 'http://127.0.0.1:3100'
const PASSWORD = process.env.AB_PASSWORD
if (!PASSWORD) { console.error('AB_PASSWORD is required'); process.exit(2) }
if (!/localhost|127\.0\.0\.1|staging/.test(BASE)) {
  console.error(`Refusing non-local/staging target: ${BASE}`); process.exit(2)
}

let passed = 0
function check(name, cond, detail = '') {
  if (!cond) { console.error(`FAIL ${name} ${detail}`); process.exit(1) }
  passed++; console.log(`PASS ${name}${detail ? ` (${detail})` : ''}`)
}

async function login(email) {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  const cookie = (res.headers.getSetCookie?.() || [])
    .map((c) => c.split(';')[0]).filter((c) => c.startsWith('swasth-token=')).join('; ')
  return { status: res.status, cookie }
}
const get = (path, cookie) => fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {} })

const a = await login('a@abtest.local')
const b = await login('b@abtest.local')
check('A login', a.status === 200 && !!a.cookie, `status=${a.status}`)
check('B login', b.status === 200 && !!b.cookie, `status=${b.status}`)

// Owner reads own order; other patient gets 404 (existence not leaked).
const ownOrder = await get('/api/v1/orders/order-a', a.cookie)
check('A reads own order', ownOrder.status === 200, `status=${ownOrder.status}`)
const otherOrder = await get('/api/v1/orders/order-a', b.cookie)
check('B cannot read A order', otherOrder.status === 404, `status=${otherOrder.status}`)

// Notification lists are scoped to the caller.
const aNotifs = await (await get('/api/v1/notifications', a.cookie)).json()
const bNotifs = await (await get('/api/v1/notifications', b.cookie)).json()
const ids = (j) => JSON.stringify(j)
check('A notifications contain only A', ids(aNotifs).includes('notif-a') && !ids(aNotifs).includes('notif-b'))
check('B notifications contain only B', ids(bNotifs).includes('notif-b') && !ids(bNotifs).includes('notif-a'))

// B cannot mark A's notification read.
const mark = await fetch(`${BASE}/api/v1/notifications/notif-a/read`, {
  method: 'POST', headers: { cookie: b.cookie },
})
check('B cannot mark A notification read', [403, 404].includes(mark.status), `status=${mark.status}`)

// Logged-out: private routes 401, never data.
for (const path of ['/api/v1/orders/order-a', '/api/v1/notifications', '/api/v1/admin/stats']) {
  const res = await get(path)
  check(`logged-out ${path} is 401`, res.status === 401, `status=${res.status}`)
}
// Authenticated wrong role: 403, not 401/400.
const wrongRole = await get('/api/v1/admin/stats', a.cookie)
check('patient on admin route is 403', wrongRole.status === 403, `status=${wrongRole.status}`)

console.log(`A/B ownership: ${passed}/${passed} checks passed`)
