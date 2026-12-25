import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EmailDeliveryError,
  EmailNotConfigured,
  emailFrom,
  isEmailConfigured,
  maskEmail,
  parseFrom,
  sendEmail,
  otpEmail,
  resetLinkEmail,
} from "@/lib/email";
import { generateOtp, hashOtp, verifyOtp } from "@/lib/auth";

const MSG = { to: "patient@example.in", subject: "स्वस्थ — आपका लॉगिन कोड", html: "<p>code</p>", text: "code" };

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete process.env.RESEND_API_KEY;
  delete process.env.BREVO_API_KEY;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.EMAIL_FROM;
});
afterEach(() => vi.restoreAllMocks());

describe("own email OTP crypto", () => {
  it("generates 6-digit codes", () => {
    for (let i = 0; i < 50; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });
  it("stores only a hash; verify accepts right code, rejects wrong", async () => {
    const hash = await hashOtp("483920");
    expect(hash).not.toContain("483920");
    expect(await verifyOtp("483920", hash)).toBe(true);
    expect(await verifyOtp("483921", hash)).toBe(false);
    expect(await verifyOtp("483920", "garbage")).toBe(false);
  });
});

describe("Hindi premium templates", () => {
  it.each(["register", "login", "reset"] as const)("%s template carries code, brand, 10-min expiry", (purpose) => {
    const mail = otpEmail(purpose, "483920", 10);
    expect(mail.subject).toContain("स्वस्थ");
    expect(mail.html).toContain("483920");
    expect(mail.html).toContain("#0b3b36"); // premium emerald token
    expect(mail.html).not.toContain("Georgia");
    expect(mail.html).toContain("10 मिनट");
    expect(mail.text).toContain("483920");
  });
  it("reset link template carries url, escapes html", () => {
    const mail = resetLinkEmail("https://example.in/reset-password?token=abc&x=<script>");
    expect(mail.html).not.toContain("<script>");
    expect(mail.text).toContain("token=abc");
  });
});

describe("sender config (fail-closed)", () => {
  it("default from is noreply@nirvyatech.in", () => {
    expect(emailFrom()).toBe("Swasth <noreply@nirvyatech.in>");
    expect(parseFrom(emailFrom())).toEqual({ name: "Swasth", email: "noreply@nirvyatech.in" });
  });
  it("nothing configured -> EmailNotConfigured, no fetch attempted", async () => {
    expect(isEmailConfigured()).toEqual({ resend: false, brevo: false, smtp: false, any: false });
    const fetchFn = vi.fn();
    await expect(sendEmail(MSG, fetchFn as any)).rejects.toBeInstanceOf(EmailNotConfigured);
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("partial SMTP env does not count as configured", () => {
    process.env.SMTP_HOST = "smtp.example.in";
    expect(isEmailConfigured().smtp).toBe(false);
  });
  it("maskEmail hides local part", () => {
    expect(maskEmail("rahul.sharma@example.in")).toBe("ra***@example.in");
  });
});

describe("fallback chain Resend -> Brevo -> own SMTP", () => {
  it("Resend success: Brevo/SMTP untouched, from own domain", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.BREVO_API_KEY = "xkeysib-test";
    const fetchFn = vi.fn(async () => jsonResponse(200, { id: "re_1" }));
    const smtp = { sendMail: vi.fn() };
    const r = await sendEmail(MSG, fetchFn as any, smtp as any);
    expect(r.provider).toBe("resend");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(smtp.sendMail).not.toHaveBeenCalled();
    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(init.body).from).toBe("Swasth <noreply@nirvyatech.in>");
  });

  it("Resend limit/failure -> Brevo sends", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.BREVO_API_KEY = "xkeysib-test";
    const fetchFn = vi.fn(async (url: string) =>
      url.includes("resend") ? jsonResponse(429, { message: "daily limit" }) : jsonResponse(201, { messageId: "br_1" }),
    );
    const r = await sendEmail(MSG, fetchFn as any);
    expect(r.provider).toBe("brevo");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const brevoBody = JSON.parse((fetchFn.mock.calls[1] as any[])[1].body);
    expect(brevoBody.sender).toEqual({ name: "Swasth", email: "noreply@nirvyatech.in" });
    expect(brevoBody.to).toEqual([{ email: MSG.to }]);
  });

  it("Resend + Brevo down -> own SMTP sends", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.BREVO_API_KEY = "xkeysib-test";
    process.env.SMTP_HOST = "smtp.nirvyatech.in";
    process.env.SMTP_USER = "noreply@nirvyatech.in";
    process.env.SMTP_PASS = "app-password";
    const fetchFn = vi.fn(async () => jsonResponse(500));
    const smtp = { sendMail: vi.fn(async () => ({ messageId: "smtp_1" })) };
    const r = await sendEmail(MSG, fetchFn as any, smtp as any);
    expect(r.provider).toBe("smtp");
    expect(smtp.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Swasth <noreply@nirvyatech.in>", to: MSG.to }),
    );
  });

  it("only SMTP configured -> sends via SMTP", async () => {
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_USER = "noreply@nirvyatech.in";
    process.env.SMTP_PASS = "app-password";
    const smtp = { sendMail: vi.fn(async () => ({ messageId: "smtp_2" })) };
    const r = await sendEmail(MSG, vi.fn() as any, smtp as any);
    expect(r.provider).toBe("smtp");
  });

  it("all providers fail -> EmailDeliveryError, body never logged", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.BREVO_API_KEY = "xkeysib-test";
    process.env.SMTP_HOST = "smtp.nirvyatech.in";
    process.env.SMTP_USER = "noreply@nirvyatech.in";
    process.env.SMTP_PASS = "app-password";
    const secretMsg = { ...MSG, html: "<p>483920</p>", text: "483920" };
    const fetchFn = vi.fn(async () => jsonResponse(500));
    const smtp = { sendMail: vi.fn(async () => { throw new Error("ECONNREFUSED smtp port blocked"); }) };
    await expect(sendEmail(secretMsg, fetchFn as any, smtp as any)).rejects.toBeInstanceOf(EmailDeliveryError);
    const logged = (console.error as any).mock.calls.flat().join(" ");
    expect(logged).not.toContain("483920");
    expect(logged).toContain("pa***@example.in");
  });

  it("network throw on Resend also falls back", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.BREVO_API_KEY = "xkeysib-test";
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes("resend")) throw new Error("fetch failed");
      return jsonResponse(201, { messageId: "br_2" });
    });
    expect((await sendEmail(MSG, fetchFn as any)).provider).toBe("brevo");
  });
});
