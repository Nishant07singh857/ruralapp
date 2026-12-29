// Swasth email templates — Hindi-first, Clevaro branding (same tokens
// as src/app/globals.css --sw-*: cream #faf7f0, forest #0b3b36,
// lime #e8c476 accent-only, ink #10201b, muted #55665a). Email clients
// get hex literals + a system sans stack (no webfonts, no serif).
// OTP codes appear ONLY inside the email body sent to the account owner;
// they are never logged or returned in API responses.

export type EmailOtpPurpose = 'register' | 'login' | 'reset'

const PURPOSE_HI: Record<EmailOtpPurpose, { subject: string; heading: string; line: string }> = {
  register: {
    subject: 'स्वस्थ — अपना ईमेल पक्का करें',
    heading: 'स्वागत है!',
    line: 'अपना खाता पक्का करने के लिए यह कोड डालें:',
  },
  login: {
    subject: 'स्वस्थ — आपका लॉगिन कोड',
    heading: 'लॉगिन कोड',
    line: 'लॉगिन करने के लिए यह कोड डालें:',
  },
  reset: {
    subject: 'स्वस्थ — पासवर्ड बदलने का कोड',
    heading: 'पासवर्ड बदलें',
    line: 'नया पासवर्ड बनाने के लिए यह कोड डालें:',
  },
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function shell(heading: string, inner: string): string {
  return `<!doctype html><html lang="hi"><body style="margin:0;background:#faf7f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Devanagari',Arial,sans-serif;color:#10201b">
<div style="max-width:480px;margin:0 auto;padding:32px 24px">
<div style="text-align:center;padding:28px 24px;background:#0b3b36;border-radius:18px 18px 0 0">
<div style="font-size:30px;font-weight:600;color:#faf7f0">स्वस्थ</div>
<div style="width:56px;height:3px;background:#e8c476;margin:12px auto 0;border-radius:2px"></div>
<div style="color:#e8c476;font-size:13px;margin-top:10px;letter-spacing:2px">SWASTH · NIRVYATECH</div>
</div>
<div style="background:#ffffff;padding:32px 28px;border-radius:0 0 18px 18px;box-shadow:0 18px 40px rgba(18,36,28,.14)">
<h1 style="font-size:22px;margin:0 0 14px;color:#0b3b36">${escapeHtml(heading)}</h1>
${inner}
<p style="font-size:13px;color:#55665a;line-height:1.6;margin:22px 0 0">अगर यह कोड आपने नहीं माँगा, तो इसे किसी को न बताएँ और इस ईमेल को छोड़ दें। स्वस्थ की टीम कभी कोड नहीं पूछती।</p>
</div>
<p style="text-align:center;font-size:12px;color:#55665a;margin-top:18px">स्वस्थ आँगन · गाँव की सेहत, अपने आँगन से</p>
</div></body></html>`
}

export function otpEmail(purpose: EmailOtpPurpose, otp: string, expiryMinutes = 10): { subject: string; html: string; text: string } {
  const p = PURPOSE_HI[purpose]
  const inner = `<p style="font-size:16px;line-height:1.6;margin:0">${escapeHtml(p.line)}</p>
<div style="text-align:center;margin:24px 0"><span style="display:inline-block;font-size:36px;letter-spacing:10px;font-weight:bold;color:#0b3b36;background:#faf7f0;border:2px solid #e8c476;border-radius:14px;padding:14px 22px 14px 32px">${escapeHtml(otp)}</span></div>
<p style="font-size:14px;color:#55665a;margin:0">यह कोड <b>${expiryMinutes} मिनट</b> में खत्म हो जाएगा और सिर्फ़ एक बार चलेगा।</p>`
  return {
    subject: p.subject,
    html: shell(p.heading, inner),
    text: `स्वस्थ — ${p.line}\n\nकोड: ${otp}\n\nयह कोड ${expiryMinutes} मिनट में खत्म हो जाएगा और सिर्फ़ एक बार चलेगा। अगर यह कोड आपने नहीं माँगा, तो किसी को न बताएँ।`,
  }
}

export function resetLinkEmail(url: string): { subject: string; html: string; text: string } {
  const inner = `<p style="font-size:16px;line-height:1.6;margin:0">नया पासवर्ड बनाने के लिए नीचे दबाएँ। यह लिंक 30 मिनट में खत्म हो जाएगा।</p>
<div style="text-align:center;margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#0b3b36;color:#faf7f0;text-decoration:none;font-size:16px;padding:14px 30px;border-radius:12px">नया पासवर्ड बनाएँ</a></div>`
  return {
    subject: 'स्वस्थ — पासवर्ड बदलें',
    html: shell('पासवर्ड बदलें', inner),
    text: `स्वस्थ — नया पासवर्ड बनाने के लिए यह लिंक खोलें (30 मिनट में खत्म):\n${url}\n\nअगर यह आपने नहीं माँगा, तो इस ईमेल को छोड़ दें।`,
  }
}
