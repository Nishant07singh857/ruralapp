import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withApiErrorEnvelope, safeProviderError } from "@/lib/api-error-envelope";
import { parseBody, emptyBodySchema } from "@/lib/validation";
import { JOBS, dueJobs, validateConfig } from "../../scripts/cron-tick.mjs";

/**
 * AI KAIN audit items 13/14/15/42/62 regression guards:
 * route table generated + fresh, mutating routes validated, every
 * handler behind a generic-500 envelope, provider err.message never
 * forwarded, cron caller fail-closed, env example + render.yaml cover
 * every key the code reads.
 */

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

function routeFiles(dir = join(root, "src/app/api")): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...routeFiles(p));
    else if (e.name === "route.ts") out.push(p);
  }
  return out.sort();
}

describe("withApiErrorEnvelope (item 15)", () => {
  it("uncaught error -> generic 500 envelope, raw message never leaks", async () => {
    const handler = withApiErrorEnvelope(async (_req: Request) => {
      throw new Error("postgres://user:secret@host/db connection refused");
    });
    const res = await handler(new Request("http://localhost/api/v1/x"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).not.toContain("secret");
    expect(body.error.message).not.toContain("postgres");
    expect(body.error.request_id).toBeTruthy();
    expect(res.headers.get("x-request-id")).toBe(body.error.request_id);
  });

  it("successful and handled-error responses pass through untouched", async () => {
    const okRes = await withApiErrorEnvelope(async (_req: Request) =>
      Response.json({ success: true, data: 1 }),
    )(new Request("http://localhost/api/v1/x"));
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).data).toBe(1);

    const handled = await withApiErrorEnvelope(async (_req: Request) =>
      Response.json({ success: false, error: { code: "X", message: "designed" } }, { status: 409 }),
    )(new Request("http://localhost/api/v1/x"));
    expect(handled.status).toBe(409);
    expect((await handled.json()).error.message).toBe("designed");
  });

  it("Next.js control-flow errors (redirect/notFound) are rethrown", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/home;307;" });
    const handler = withApiErrorEnvelope(async (_req: Request) => {
      throw redirect;
    });
    await expect(handler(new Request("http://localhost/api/v1/x"))).rejects.toBe(redirect);
  });

  it("safeProviderError keeps code/status, replaces message, sanitises junk", () => {
    const fb = { code: "PROVIDER_ERROR", message: "Please try again later." };
    expect(safeProviderError({ code: "ABDM_NOT_CONFIGURED", status: 503, message: "missing: FOO_SECRET" }, fb))
      .toEqual({ code: "ABDM_NOT_CONFIGURED", message: fb.message, status: 503 });
    expect(safeProviderError({ code: "bad code!", status: 9999, message: "x" }, fb))
      .toEqual({ code: "PROVIDER_ERROR", message: fb.message, status: 502 });
    expect(safeProviderError(new Error("boom"), fb).message).toBe(fb.message);
    expect(safeProviderError(null, fb).status).toBe(502);
  });
});

describe("emptyBodySchema (item 14, no-input actions)", () => {
  const req = (body?: string) =>
    new Request("http://localhost/api/v1/x", { method: "POST", body });
  it("absent body and {} pass, unknown fields stripped", async () => {
    expect((await parseBody(req(), emptyBodySchema)).ok).toBe(true);
    const withExtra = await parseBody(req(JSON.stringify({ anything: 1 })), emptyBodySchema);
    expect(withExtra.ok).toBe(true);
    if (withExtra.ok) expect(withExtra.data).toEqual({});
  });
  it("malformed JSON is a 400, array body is a 400", async () => {
    const bad = await parseBody(req("{nope"), emptyBodySchema);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.response.status).toBe(400);
    expect((await parseBody(req("[1,2]"), emptyBodySchema)).ok).toBe(false);
  });
});

describe("route table + coverage guards (items 13/14/15)", () => {
  it("docs/API_ROUTES.md is generated and fresh", () => {
    const out = execFileSync("node", ["scripts/generate-api-routes.mjs", "--check"], {
      cwd: root, encoding: "utf8",
    });
    expect(out).toContain("up to date");
  });

  it("every exported handler is behind an error envelope", () => {
    const bare: string[] = [];
    for (const file of routeFiles()) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/^export const (GET|POST|PUT|PATCH|DELETE) = ([^\n]*)/gm)) {
        if (!m[2].includes("withObservability") && !m[2].includes("withApiErrorEnvelope")) {
          bare.push(`${file} ${m[1]}`);
        }
      }
      for (const m of src.matchAll(/^export async function (GET|POST|PUT|PATCH|DELETE)\s*\(/gm)) {
        bare.push(`${file} ${m[1]} (bare export)`);
      }
    }
    expect(bare).toEqual([]);
  });

  it("every mutating route file validates input (zod/custom/inherited)", () => {
    const missing: string[] = [];
    for (const file of routeFiles()) {
      const src = readFileSync(file, "utf8");
      const mutating = /^export const (POST|PUT|PATCH|DELETE) =/m.test(src)
        || /^export async function (POST|PUT|PATCH|DELETE)\s*\(/m.test(src);
      if (!mutating) continue;
      const validated =
        (/from '@\/lib\/validation'/.test(src) && /parseBody|parseQuery|parseParams|validateInput/.test(src))
        || (/from 'zod'/.test(src) && /z\.object|safeParse/.test(src))
        || /parseBackupReport/.test(src)
        || (/from '\.\.\/route'/.test(src) && /validation is inherited/.test(src));
      if (!validated) missing.push(file);
    }
    expect(missing).toEqual([]);
  });

  it("provider/unknown err.message is never forwarded to the client", () => {
    const leaks: string[] = [];
    for (const file of routeFiles()) {
      const src = readFileSync(file, "utf8");
      if (/message:\s*err\?\.message/.test(src)) leaks.push(`${file}: message: err?.message`);
      if (/badRequest\(err\.message/.test(src)) leaks.push(`${file}: badRequest(err.message)`);
      if (/message:\s*e\.message\s*\|\|/.test(src)) leaks.push(`${file}: message: e.message ||`);
    }
    expect(leaks).toEqual([]);
  });
});

describe("cron caller (item 62)", () => {
  it("schedule: 15-min jobs always due, hourly/daily in their window", () => {
    const names = (d: Date) => dueJobs(d).map((j: { name: string }) => j.name);
    // 10:07 UTC — 15-min jobs + hourly, no daily.
    expect(names(new Date("2026-12-21T10:07:00Z"))).toEqual([
      "support-escalations", "storage-purge", "payout-sync", "notification-outbox", "refill-reminders",
    ]);
    // 10:20 UTC — hourly window passed.
    expect(names(new Date("2026-12-21T10:20:00Z"))).toEqual([
      "support-escalations", "storage-purge", "payout-sync", "notification-outbox",
    ]);
    // 03:05 UTC — licences + dunning daily window.
    expect(names(new Date("2026-12-21T03:05:00Z"))).toContain("licences-expiring");
    expect(names(new Date("2026-12-21T03:05:00Z"))).toContain("subscription-dunning");
    // 19:05 UTC — cleanup daily window.
    expect(names(new Date("2026-12-21T19:05:00Z"))).toContain("cleanup");
    expect(JOBS).toHaveLength(9);
  });

  it("config fails closed: no secret / no base / plain http", () => {
    expect(validateConfig({ NODE_ENV: "test",}).ok).toBe(false);
    expect(validateConfig({ NODE_ENV: "test", CRON_SECRET: "s" }).ok).toBe(false);
    expect(validateConfig({ NODE_ENV: "test", CRON_SECRET: "s", APP_BASE_URL: "http://example.com" }).ok).toBe(false);
    expect(validateConfig({ NODE_ENV: "test", CRON_SECRET: "s", APP_BASE_URL: "https://example.com/" }))
      .toMatchObject({ ok: true, base: "https://example.com" });
    expect(validateConfig({ NODE_ENV: "test", CRON_SECRET: "s", APP_BASE_URL: "http://localhost:3000" }).ok).toBe(true);
  });

  it("docs/CRON_SCHEDULE.md lists every job endpoint + secret header", () => {
    const doc = read("docs/CRON_SCHEDULE.md");
    for (const job of JOBS) expect(doc).toContain(job.path);
    expect(doc).toContain("x-cron-secret");
    expect(doc).toContain("backup-verify");
  });
});

describe("env coverage (item 42)", () => {
  const exampleKeys = new Set(
    [...read(".env.example").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]),
  );

  it(".env.example covers every process.env key in code (except platform CI/NEXT_RUNTIME)", () => {
    const codeKeys = new Set<string>();
    const scan = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules") continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) scan(p);
        else if (/\.(ts|tsx|mjs|js|prisma)$/.test(e.name)) {
          const src = readFileSync(p, "utf8");
          for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) codeKeys.add(m[1]);
          for (const m of src.matchAll(/env\("([A-Z][A-Z0-9_]*)"\)/g)) codeKeys.add(m[1]);
        }
      }
    };
    for (const d of ["src", "scripts", "prisma"]) scan(join(root, d));
    for (const f of ["next.config.ts", "playwright.config.ts", "sentry.client.config.ts", "sentry.server.config.ts"]) {
      try {
        for (const m of read(f).matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) codeKeys.add(m[1]);
      } catch { /* optional config */ }
    }
    const missing = [...codeKeys].filter(
      (k) => !exampleKeys.has(k) && k !== "CI" && k !== "NEXT_RUNTIME",
    );
    expect(missing).toEqual([]);
    expect(exampleKeys.has("DIRECT_URL")).toBe(true);
  });

  it("render.yaml declares every example key, sync:false (NODE_ENV=production)", () => {
    const yaml = read("render.yaml");
    const declared = new Map<string, string>();
    for (const m of yaml.matchAll(/^ {6}- key: ([A-Z][A-Z0-9_]*)\n {8}(sync: false|value: production)$/gm)) {
      declared.set(m[1], m[2]);
    }
    const missing = [...exampleKeys].filter((k) => !declared.has(k));
    expect(missing).toEqual([]);
    expect(declared.get("NODE_ENV")).toBe("value: production");
    for (const [k, v] of declared) {
      if (k !== "NODE_ENV") expect(v, k).toBe("sync: false");
    }
    // No real values in the blueprint.
    expect(yaml).not.toMatch(/value: (?!production$)/m);
  });
});
