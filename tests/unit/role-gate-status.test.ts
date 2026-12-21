import { describe, expect, it, vi } from "vitest";

// Audit item 23: private-route status santulan. roleGate/sessionGate are
// the single helpers: no session -> 401, wrong role -> 403, never 400.

const state: { session: Record<string, unknown> | null } = { session: null };

vi.mock("@/lib/auth", () => ({
  verifySession: vi.fn(async () => state.session),
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(async () => ({
        tokenVersion: 0,
        role: state.session?.role,
        active: true,
        mustChangePassword: false,
        userRoles: [{ role: { name: state.session?.role } }],
      })),
    },
  },
}));

import { roleGate, sessionGate } from "@/lib/api";

const req = (cookie?: string) =>
  new Request("http://localhost/api/v1/admin/stats", {
    headers: cookie ? { cookie } : {},
  });

describe("roleGate/sessionGate status (audit 23)", () => {
  it("no session -> 401 UNAUTHORIZED", async () => {
    state.session = null;
    const gate = await roleGate(req(), ["ADMIN"]);
    expect(gate.session).toBeUndefined();
    expect(gate.response?.status).toBe(401);
    const body = await gate.response!.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("authenticated wrong role -> 403 FORBIDDEN", async () => {
    state.session = { userId: "u1", role: "PATIENT", name: "P", email: "p@x.local", tv: 0 };
    const gate = await roleGate(req("swasth-token=t"), ["ADMIN", "SUPER_ADMIN"]);
    expect(gate.session).toBeUndefined();
    expect(gate.response?.status).toBe(403);
    const body = await gate.response!.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("right role -> session passes through", async () => {
    state.session = { userId: "u2", role: "ADMIN", name: "A", email: "a@x.local", tv: 0 };
    const gate = await roleGate(req("swasth-token=t"), ["ADMIN"]);
    expect(gate.session?.userId).toBe("u2");
    expect(gate.response).toBeUndefined();
  });

  it("sessionGate: logged-out 401, any role passes", async () => {
    state.session = null;
    expect((await sessionGate(req())).response?.status).toBe(401);
    state.session = { userId: "u3", role: "ASHA_WORKER", name: "S", email: "s@x.local", tv: 0 };
    const gate = await sessionGate(req("swasth-token=t"));
    expect(gate.session?.role).toBe("ASHA_WORKER");
  });
});
