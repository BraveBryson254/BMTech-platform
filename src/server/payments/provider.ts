import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export interface ChargeResult {
  status: "succeeded" | "failed" | "pending";
  amountMinor: number;
  currency: string;
  channel: string | null;
  feeMinor: number | null;
  failureReason: string | null;
  authorization: { code: string; reusable: boolean; last4: string | null; brand: string | null } | null;
}

export interface WebhookEvent {
  eventKey: string;
  type: string;
  reference: string | null;
  data: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly name: string;
  initialize(input: { reference: string; amountMinor: number; currency: string; email: string; callbackUrl: string; metadata: Record<string, string>; split?: Record<string, unknown> }): Promise<{ checkoutUrl: string; providerReference: string }>;
  verify(reference: string): Promise<ChargeResult>;
  chargeAuthorization(input: { reference: string; authorizationCode: string; email: string; amountMinor: number; currency: string }): Promise<ChargeResult>;
  verifySignature(rawBody: string, headers: Headers): boolean;
  parseWebhook(body: unknown): WebhookEvent;
  refund(input: { reference: string; amountMinor: number }): Promise<{ providerReference: string; status: "pending" | "processed" | "failed" }>;
  createRecipient(input: { method: "mpesa" | "bank"; name: string; accountNumber: string; bankCode: string | null; currency: string }): Promise<string>;
  transfer(input: { reference: string; recipientCode: string; amountMinor: number; currency: string; reason: string }): Promise<{ providerReference: string; status: "pending" | "success" | "failed" }>;
}

export class PaymentConfigError extends Error {}

/**
 * Paystack (Kenya: card and M-Pesa). Amounts are sent in the currency's minor unit, as Paystack expects.
 * PAYSTACK_API_BASE lets tests point at a local contract stub; production uses the real API.
 * Live keys are refused unless the founder has approved going live (PAYMENTS_LIVE_APPROVED=1).
 */
export class Paystack implements PaymentProvider {
  readonly name = "paystack";
  private readonly base = process.env.PAYSTACK_API_BASE ?? "https://api.paystack.co";

  private secret(): string {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key) throw new PaymentConfigError("Payments are not configured yet (PAYSTACK_SECRET_KEY is missing).");
    if (key.startsWith("sk_live_") && process.env.PAYMENTS_LIVE_APPROVED !== "1") {
      throw new PaymentConfigError("Live payment keys are blocked until BMTech approves going live.");
    }
    return key;
  }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.secret()}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
    if (!res.ok || !json?.status) throw new Error(`Paystack ${path} failed: ${res.status} ${json?.message ?? ""}`.trim());
    return json.data as T;
  }

  async initialize(input: Parameters<PaymentProvider["initialize"]>[0]) {
    const data = await this.call<{ authorization_url: string; reference: string }>("POST", "/transaction/initialize", {
      reference: input.reference,
      amount: input.amountMinor,
      currency: input.currency,
      email: input.email,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
      channels: ["card", "mobile_money"],
      ...(input.split ? { split: input.split } : {}),
    });
    return { checkoutUrl: data.authorization_url, providerReference: data.reference };
  }

  private toResult(d: PaystackTxn): ChargeResult {
    const status = d.status === "success" ? "succeeded" : ["failed", "abandoned", "reversed"].includes(d.status) ? "failed" : "pending";
    const auth = d.authorization?.authorization_code
      ? { code: d.authorization.authorization_code, reusable: !!d.authorization.reusable, last4: d.authorization.last4 ?? null, brand: d.authorization.brand ?? null }
      : null;
    return { status, amountMinor: d.amount, currency: d.currency, channel: d.channel ?? null, feeMinor: d.fees ?? null, failureReason: status === "failed" ? (d.gateway_response ?? d.status) : null, authorization: auth };
  }

  async verify(reference: string) {
    return this.toResult(await this.call<PaystackTxn>("GET", `/transaction/verify/${encodeURIComponent(reference)}`));
  }

  async chargeAuthorization(input: Parameters<PaymentProvider["chargeAuthorization"]>[0]) {
    return this.toResult(await this.call<PaystackTxn>("POST", "/transaction/charge_authorization", {
      reference: input.reference, authorization_code: input.authorizationCode, email: input.email, amount: input.amountMinor, currency: input.currency,
    }));
  }

  verifySignature(rawBody: string, headers: Headers): boolean {
    const given = headers.get("x-paystack-signature");
    if (!given || !/^[0-9a-f]{128}$/i.test(given)) return false;
    const expected = createHmac("sha512", this.secret()).update(rawBody).digest();
    return timingSafeEqual(expected, Buffer.from(given, "hex"));
  }

  parseWebhook(body: unknown): WebhookEvent {
    const b = body as { event?: string; data?: Record<string, unknown> };
    const data = b.data ?? {};
    // Refund events carry the original charge as transaction_reference.
    // Dispute events carry it inside the transaction object.
    const ref = data.reference ?? data.transaction_reference ?? (data.transaction as { reference?: unknown } | undefined)?.reference;
    const reference = typeof ref === "string" ? ref : null;
    // Paystack can resend an event; the (event, id/reference, status) triple identifies it.
    const id = String(data.id ?? reference ?? "");
    return { eventKey: `${b.event}:${id}:${String(data.status ?? "")}`, type: String(b.event ?? "unknown"), reference, data };
  }

  async refund(input: { reference: string; amountMinor: number }) {
    const d = await this.call<{ id: number; status: string }>("POST", "/refund", { transaction: input.reference, amount: input.amountMinor });
    return { providerReference: String(d.id), status: d.status === "processed" ? ("processed" as const) : d.status === "failed" ? ("failed" as const) : ("pending" as const) };
  }

  async createRecipient(input: Parameters<PaymentProvider["createRecipient"]>[0]) {
    const d = await this.call<{ recipient_code: string }>("POST", "/transferrecipient", {
      type: input.method === "mpesa" ? "mobile_money" : "kepss",
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.method === "mpesa" ? "MPESA" : input.bankCode,
      currency: input.currency,
    });
    return d.recipient_code;
  }

  async transfer(input: Parameters<PaymentProvider["transfer"]>[0]) {
    const d = await this.call<{ transfer_code: string; status: string }>("POST", "/transfer", {
      source: "balance", amount: input.amountMinor, currency: input.currency, recipient: input.recipientCode, reference: input.reference, reason: input.reason,
    });
    return { providerReference: d.transfer_code, status: d.status === "success" ? ("success" as const) : d.status === "failed" ? ("failed" as const) : ("pending" as const) };
  }
}

interface PaystackTxn {
  status: string;
  amount: number;
  currency: string;
  channel?: string;
  fees?: number;
  gateway_response?: string;
  authorization?: { authorization_code?: string; reusable?: boolean; last4?: string; brand?: string };
}

let instance: PaymentProvider | null = null;
export const paymentProvider = (): PaymentProvider => (instance ??= new Paystack());
/** Tests swap in a fake. */
export const setPaymentProvider = (p: PaymentProvider | null) => void (instance = p);
