import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  booleanSchema,
  emailSchema,
  idSchema,
  latitudeSchema,
  longitudeSchema,
  numericSchema,
  otpSchema,
  paginationQuerySchema,
  paiseSchema,
  parseBody,
  parseParams,
  parseQuery,
  phoneSchema,
  phoneStringSchema,
  pincodeSchema,
  validateInput,
} from "@/lib/validation";

// API input validation (worker C): shared primitives, parse helpers, and the
// one consistent 400 shape. Unknown fields are STRIPPED (see
// src/lib/validation/common.ts for the rationale).

describe("primitives", () => {
  it("idSchema accepts opaque ids, rejects empty/whitespace/slashes", () => {
    expect(idSchema.parse("clx123abc")).toBe("clx123abc");
    expect(idSchema.safeParse("").success).toBe(false);
    expect(idSchema.safeParse("a b").success).toBe(false);
    expect(idSchema.safeParse("a/b").success).toBe(false);
    expect(idSchema.safeParse(42).success).toBe(false);
  });

  it("emailSchema trims, lowercases, and validates", () => {
    expect(emailSchema.parse("  Foo@Bar.COM ")).toBe("foo@bar.com");
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
    expect(emailSchema.safeParse("").success).toBe(false);
  });

  it("phoneSchema normalises Indian mobiles to 10-digit national form", () => {
    expect(phoneSchema.parse("+91 98765 43210")).toBe("9876543210");
    expect(phoneSchema.parse("09876543210")).toBe("9876543210");
    expect(phoneSchema.parse(9876543210)).toBe("9876543210");
    expect(phoneSchema.safeParse("1234567890").success).toBe(false);
    expect(phoneSchema.safeParse("01141551234").success).toBe(false);
  });

  it("phoneStringSchema validates without transforming", () => {
    expect(phoneStringSchema.parse("+91 98765 43210")).toBe("+91 98765 43210");
    expect(phoneStringSchema.safeParse("999").success).toBe(false);
  });

  it("pincodeSchema accepts 6-digit pincodes as string or number", () => {
    expect(pincodeSchema.parse("110001")).toBe("110001");
    expect(pincodeSchema.parse(110001)).toBe("110001");
    expect(pincodeSchema.safeParse("012345").success).toBe(false);
    expect(pincodeSchema.safeParse("11001").success).toBe(false);
  });

  it("paiseSchema requires non-negative integer paise", () => {
    expect(paiseSchema.parse(49900)).toBe(49900);
    expect(paiseSchema.parse("49900")).toBe(49900);
    expect(paiseSchema.parse(0)).toBe(0);
    expect(paiseSchema.safeParse(499.5).success).toBe(false);
    expect(paiseSchema.safeParse(-100).success).toBe(false);
    expect(paiseSchema.safeParse("12.5").success).toBe(false);
  });

  it("numericSchema accepts numbers and numeric strings, rejects junk", () => {
    expect(numericSchema.parse("12.5")).toBe(12.5);
    expect(numericSchema.parse(-3)).toBe(-3);
    expect(numericSchema.safeParse("abc").success).toBe(false);
    expect(numericSchema.safeParse("").success).toBe(false);
    expect(numericSchema.safeParse(Number.NaN).success).toBe(false);
  });

  it("latitude/longitude enforce ranges", () => {
    expect(latitudeSchema.parse("28.61")).toBe(28.61);
    expect(latitudeSchema.safeParse(91).success).toBe(false);
    expect(longitudeSchema.parse(-180)).toBe(-180);
    expect(longitudeSchema.safeParse(181).success).toBe(false);
  });

  it("otpSchema accepts 4-8 digit codes", () => {
    expect(otpSchema.parse("123456")).toBe("123456");
    expect(otpSchema.parse(1234)).toBe("1234");
    expect(otpSchema.safeParse("12ab56").success).toBe(false);
    expect(otpSchema.safeParse("123").success).toBe(false);
  });

  it("booleanSchema accepts booleans and query-string forms", () => {
    expect(booleanSchema.parse(true)).toBe(true);
    expect(booleanSchema.parse("true")).toBe(true);
    expect(booleanSchema.parse("0")).toBe(false);
    expect(booleanSchema.safeParse("yes").success).toBe(false);
  });

  it("paginationQuerySchema coerces and bounds page/limit", () => {
    expect(paginationQuerySchema.parse({ page: "2", limit: "50" })).toEqual({ page: 2, limit: 50 });
    expect(paginationQuerySchema.parse({})).toEqual({});
    expect(paginationQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: "abc" }).success).toBe(false);
  });
});

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1) });

function jsonRequest(body: string): Request {
  return new Request("http://localhost/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

describe("parseBody", () => {
  it("returns validated data and strips unknown fields", async () => {
    const result = await parseBody(
      jsonRequest(JSON.stringify({ email: "A@B.com", password: "secret", role: "ADMIN" })),
      loginSchema,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({ email: "a@b.com", password: "secret" });
  });

  it("rejects wrong types with the consistent 400 shape", async () => {
    const result = await parseBody(jsonRequest(JSON.stringify({ email: "nope", password: 42 })), loginSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      const json = await result.response.json();
      expect(json.success).toBe(false);
      expect(json.code).toBe("VALIDATION_ERROR");
      expect(json.error.code).toBe("VALIDATION_ERROR");
      expect(Array.isArray(json.issues)).toBe(true);
      expect(json.issues.map((i: { path: string }) => i.path)).toEqual(
        expect.arrayContaining(["email", "password"]),
      );
      expect(json.error.issues).toEqual(json.issues);
    }
  });

  it("does not echo submitted values in issues (no password leakage)", async () => {
    const result = await parseBody(jsonRequest(JSON.stringify({ email: "x", password: "hunter2secret" })), loginSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const text = await result.response.text();
      expect(text).not.toContain("hunter2secret");
    }
  });

  it("treats an empty body as {} for action-style POSTs", async () => {
    const schema = z.object({ reason: z.string().optional() });
    const result = await parseBody(jsonRequest(""), schema);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({});
  });

  it("rejects malformed JSON with 400 instead of silently using {}", async () => {
    const result = await parseBody(jsonRequest("{not json"), loginSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      const json = await result.response.json();
      expect(json.code).toBe("VALIDATION_ERROR");
      expect(json.issues[0].path).toBe("(body)");
    }
  });

  it("rejects a JSON array body for object schemas", async () => {
    const result = await parseBody(jsonRequest("[1,2,3]"), loginSchema);
    expect(result.ok).toBe(false);
  });
});

describe("parseQuery / parseParams / validateInput", () => {
  it("parseQuery validates declared keys and ignores unknown params", () => {
    const schema = z.object({ page: paginationQuerySchema.shape.page, status: z.string().max(100).optional() });
    const req = new Request("http://localhost/api/v1/reviews?page=3&status=OPEN&utm_source=x");
    const result = parseQuery(req, schema);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({ page: 3, status: "OPEN" });
  });

  it("parseQuery rejects malformed values", () => {
    const schema = z.object({ limit: paginationQuerySchema.shape.limit });
    const result = parseQuery(new Request("http://localhost/api/v1/medicines?limit=abc"), schema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(400);
  });

  it("parseParams validates route ids", () => {
    const schema = z.object({ id: idSchema });
    expect(parseParams({ id: "abc123" }, schema).ok).toBe(true);
    expect(parseParams({ id: "" }, schema).ok).toBe(false);
    expect(parseParams({ id: "a/b" }, schema).ok).toBe(false);
  });

  it("validateInput passes loose webhook-style payloads, rejects wrong types", () => {
    const schema = z.looseObject({
      event: z.string().max(100).optional(),
      payload: z.looseObject({
        payment: z.looseObject({
          entity: z.looseObject({ id: z.string().optional(), amount: z.number().int().min(0).optional() }).optional(),
        }).optional(),
      }).optional(),
    });
    expect(validateInput(schema, { event: "payment.captured", payload: { payment: { entity: { id: "pay_1", amount: 100, extra: true } } }, future: 1 }).ok).toBe(true);
    expect(validateInput(schema, { event: 42 }).ok).toBe(false);
    expect(validateInput(schema, { payload: { payment: { entity: { amount: "100" } } } }).ok).toBe(false);
  });
});
