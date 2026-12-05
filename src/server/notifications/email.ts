import "server-only";

export interface EmailMessage { to: string; subject: string; text: string; html: string; headers?: Record<string, string> }
export interface EmailSender { name: string; send(m: EmailMessage): Promise<{ id?: string }> }

/** Transactional email over Resend's HTTP API. Configured only when RESEND_API_KEY and EMAIL_FROM are set. */
export function resend(apiKey: string, from: string): EmailSender {
  return {
    name: "resend",
    async send(m) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html, headers: m.headers }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return { id: ((await res.json()) as { id?: string }).id };
    },
  };
}

let override: EmailSender | null | undefined;
/** Tests swap the sender. */
export const setEmailSender = (s: EmailSender | null | undefined) => void (override = s);

/** The configured sender, or null when none is set up (messages are then marked skipped, never "sent"). */
export function emailSender(): EmailSender | null {
  if (override !== undefined) return override;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  return key && from ? resend(key, from) : null;
}
