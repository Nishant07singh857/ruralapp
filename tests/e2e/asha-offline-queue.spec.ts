import { expect, test } from "@playwright/test";

// ASHA offline queue encryption journey (audit D-16 / P2 Batch C)
// against the REAL seeded database (prisma/seed.ts ASHA demo worker +
// household/member demo-asha-*), same harness as journeys.spec.ts:
// CI seeds with SEED_DEMO_PASSWORD and exports E2E_SEED_PASSWORD.
//
// Proves in a real browser, with the real IndexedDB device key:
//  1. a legacy plaintext queue (pre-encryption build) migrates to an
//     AES-GCM envelope on panel load — plaintext key gone, memberId
//     not readable in storage, count metadata intact;
//  2. back online, the migrated item decrypts and syncs, and the
//     queue clears.

const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD;
const ASHA = "asha@swasth.demo"; // seeded ASHA worker (prisma/seed.ts)
const MEMBER_ID = "demo-asha-member-1"; // seeded mother, household 1
const LEGACY_KEY = "swasth-asha-offline-queue-v1";
const ENCRYPTED_KEY = "swasth-asha-offline-queue-v2";

test("ASHA legacy plaintext queue migrates to ciphertext offline, then syncs online", async ({
  page,
  context,
}) => {
  test.skip(!SEED_PASSWORD, "E2E_SEED_PASSWORD not set (seeded DB required)");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const login = await page.request.post("/api/v1/auth/login", {
    data: { email: ASHA, password: SEED_PASSWORD },
  });
  expect(
    login.ok(),
    `seeded ASHA login failed (${login.status()}) — is the DB seeded ` +
      `with SEED_DEMO_PASSWORD matching E2E_SEED_PASSWORD?`,
  ).toBeTruthy();

  await page.goto("/asha");
  await expect(page.locator("body")).toContainText(/asha|आशा/i, {
    timeout: 15_000,
  });

  // Plant a pre-encryption plaintext queue, as an old build left it.
  const clientId = `e2e-asha-visit-${Date.now()}`;
  await page.evaluate(
    ({ legacyKey, item }) => {
      localStorage.setItem(legacyKey, JSON.stringify([item]));
    },
    {
      legacyKey: LEGACY_KEY,
      item: {
        clientId,
        kind: "visit",
        payload: {
          clientId,
          memberId: MEMBER_ID,
          visitType: "ANC",
          answers: {},
          systolic: 118,
          diastolic: 76,
          recordedAt: new Date().toISOString(),
        },
        queuedAt: Date.now(),
        attempts: 0,
      },
    },
  );

  // Offline reload: SyncBanner loads the queue (migration runs) but
  // sync cannot complete, so the envelope must persist at rest.
  await context.setOffline(true);
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ legacyKey, encryptedKey }) => ({
            legacy: localStorage.getItem(legacyKey),
            encrypted: localStorage.getItem(encryptedKey),
          }),
          { legacyKey: LEGACY_KEY, encryptedKey: ENCRYPTED_KEY },
        ),
      { timeout: 15_000 },
    )
    .toMatchObject({ legacy: null, encrypted: expect.any(String) });

  const envelope = await page.evaluate(
    (encryptedKey) => localStorage.getItem(encryptedKey),
    ENCRYPTED_KEY,
  );
  expect(envelope).toBeTruthy();
  expect(envelope).not.toContain(MEMBER_ID);
  expect(envelope).not.toContain(clientId);
  expect(JSON.parse(envelope as string)).toMatchObject({
    v: 2,
    alg: "AES-GCM",
    count: 1,
  });

  // Back online + reload: auto-sync decrypts, posts /asha/sync, and
  // the queue clears (both storage keys gone).
  await context.setOffline(false);
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ legacyKey, encryptedKey }) =>
            localStorage.getItem(legacyKey) === null &&
            localStorage.getItem(encryptedKey) === null,
          { legacyKey: LEGACY_KEY, encryptedKey: ENCRYPTED_KEY },
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});
