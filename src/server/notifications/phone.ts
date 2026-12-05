import "server-only";

/** A text to a phone. `template` is set for WhatsApp, which only allows approved templates outside a 24-hour reply window. */
export interface PhoneMessage { to: string; text: string; template?: { name: string; language: string; params: string[] } }
export interface PhoneSender { name: string; send(m: PhoneMessage): Promise<{ id?: string }> }

/** Africa's Talking bulk SMS. AT_USERNAME "sandbox" uses the sandbox host. */
export function africasTalking(username: string, apiKey: string, from?: string): PhoneSender {
  const host = username === "sandbox" ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
  return {
    name: "africastalking",
    async send(m) {
      const body = new URLSearchParams({ username, to: m.to, message: m.text });
      if (from) body.set("from", from);
      const res = await fetch(`${host}/version1/messaging`, {
        method: "POST",
        headers: { apiKey, accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Africa's Talking ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const json = (await res.json()) as { SMSMessageData?: { Recipients?: { status: string; statusCode: number; messageId?: string }[] } };
      const r = json.SMSMessageData?.Recipients?.[0];
      // 100–102 are accepted states (processed, sent, queued); anything else is a failure for this recipient.
      if (!r || r.statusCode < 100 || r.statusCode > 102) throw new Error(`SMS not accepted: ${r?.status ?? "no recipient in response"}`);
      return { id: r.messageId };
    },
  };
}

/** WhatsApp Business Cloud API, template messages only. */
export function whatsappCloud(phoneNumberId: string, token: string, version = "v23.0"): PhoneSender {
  return {
    name: "whatsapp_cloud",
    async send(m) {
      if (!m.template) throw new Error("WhatsApp needs an approved template.");
      const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: m.to.replace(/^\+/, ""),
          type: "template",
          template: {
            name: m.template.name,
            language: { code: m.template.language },
            components: [{ type: "body", parameters: m.template.params.map((text) => ({ type: "text", text })) }],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return { id: ((await res.json()) as { messages?: { id: string }[] }).messages?.[0]?.id };
    },
  };
}

const overrides: Partial<Record<"sms" | "whatsapp", PhoneSender | null>> = {};
/** Tests swap senders. */
export const setPhoneSender = (channel: "sms" | "whatsapp", s: PhoneSender | null | undefined) =>
  void (s === undefined ? delete overrides[channel] : (overrides[channel] = s));

export function phoneSender(channel: "sms" | "whatsapp", smsFrom?: string): PhoneSender | null {
  if (channel in overrides) return overrides[channel] ?? null;
  const e = process.env;
  if (channel === "sms") return e.AT_USERNAME && e.AT_API_KEY ? africasTalking(e.AT_USERNAME, e.AT_API_KEY, smsFrom || undefined) : null;
  return e.WHATSAPP_PHONE_NUMBER_ID && e.WHATSAPP_ACCESS_TOKEN ? whatsappCloud(e.WHATSAPP_PHONE_NUMBER_ID, e.WHATSAPP_ACCESS_TOKEN) : null;
}
