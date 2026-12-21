// Shared k6 config for ruralapp core-API load tests (90-day partition F).
// STAGING ONLY: medicine-request + OTP scenarios create real rows / send
// real SMS if the target has MSG91 keys. Never point BASE_URL at prod.
//
// Env:
//   BASE_URL             default http://localhost:3000 (non-local staging
//                        targets also need ALLOW_LOAD_TEST_TARGET=true;
//                        production-looking hosts are always refused)
//   SWASTH_TOKEN_PATIENT JWT cookie value for a seeded patient (orders,
//                        medicine-request broadcast). Get it by logging in
//                        on staging and copying the swasth-token cookie.
//   VUS / DURATION       override the default ramping profile
//   LOAD_LAT / LOAD_LNG  geo centre for search/pharmacy scenarios

import http from 'k6/http';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

// Production guard: these scenarios create real rows and can send real SMS.
// Refuse a non-local target unless the operator explicitly opts in for a
// STAGING target, and always refuse a production-looking target.
(function assertLoadTargetAllowed() {
  if (__ENV.LOAD_ENV === 'production' || __ENV.NODE_ENV === 'production') {
    throw new Error('load tests refuse to run against production (LOAD_ENV/NODE_ENV=production)');
  }
  // k6's JS runtime has no URL global (found on first real run, audit 61):
  // parse the host with a regex instead of `new URL(...)`.
  const hostMatch = BASE_URL.match(/^https?:\/\/(\[[^\]]+\]|[^/:]+)(?::\d+)?(?:\/|$)/i);
  if (!hostMatch) throw new Error('BASE_URL is not a valid URL: refusing to run');
  const host = hostMatch[1].toLowerCase();
  const isLocal = ['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal'].includes(host);
  if (/prod/.test(host)) {
    throw new Error('load tests refuse a production-looking BASE_URL host');
  }
  if (!isLocal && __ENV.ALLOW_LOAD_TEST_TARGET !== 'true') {
    throw new Error(
      'load tests refuse a non-local BASE_URL by default. For a STAGING target only, ' +
        're-run with ALLOW_LOAD_TEST_TARGET=true after confirming it is not production.',
    );
  }
})();
export const API = `${BASE_URL}/api/v1`;
export const LAT = Number(__ENV.LOAD_LAT || 26.8467); // Lucknow-ish default
export const LNG = Number(__ENV.LOAD_LNG || 80.9462);

export function authParams(tokenEnv = 'SWASTH_TOKEN_PATIENT') {
  const token = __ENV[tokenEnv];
  if (!token) {
    throw new Error(
      `${tokenEnv} is required for this scenario (staging patient swasth-token cookie). ` +
        'See load/README.md.',
    );
  }
  return {
    headers: { 'Content-Type': 'application/json', Cookie: `swasth-token=${token}` },
    tags: { authed: 'yes' },
  };
}

export const jsonParams = {
  headers: { 'Content-Type': 'application/json' },
};

/**
 * Default profile: ramp to VUS (default 20) over 30s, hold, ramp down.
 * Thresholds are the pass/fail gate — a breach fails the k6 run (exit 99).
 */
export function profile(p95Ms, extraThresholds = {}) {
  const vus = Number(__ENV.VUS || 20);
  const duration = __ENV.DURATION || '2m';
  return {
    scenarios: {
      core: {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: [
          { duration: '30s', target: vus },
          { duration, target: vus },
          { duration: '15s', target: 0 },
        ],
        gracefulRampDown: '10s',
      },
    },
    thresholds: {
      http_req_failed: ['rate<0.01'],
      http_req_duration: [`p(95)<${p95Ms}`, `p(99)<${p95Ms * 2}`],
      checks: ['rate>0.99'],
      ...extraThresholds,
    },
  };
}

export function postJson(path, body, params) {
  return http.post(`${API}${path}`, JSON.stringify(body), params || jsonParams);
}

export function getJson(path, params) {
  return http.get(`${API}${path}`, params || jsonParams);
}

export const SEARCH_TERMS = [
  'paracetamol', 'dolo', 'cetirizine', 'amoxicillin', 'omeprazole',
  'metformin', 'azithromycin', 'ibuprofen', 'ors', 'vitamin',
];

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Small geo jitter so caches/geo indexes see varied points, not one hot key. */
export function jitteredGeo(spreadKm = 5) {
  const dLat = ((Math.random() - 0.5) * 2 * spreadKm) / 111;
  const dLng = ((Math.random() - 0.5) * 2 * spreadKm) / (111 * Math.cos((LAT * Math.PI) / 180));
  return { lat: LAT + dLat, lng: LNG + dLng };
}
