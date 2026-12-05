import { setPaymentProvider, type ChargeResult, type PaymentProvider } from "@/server/payments/provider";
import { Paystack } from "@/server/payments/provider";

/**
 * In-memory payment provider for integration tests: records initialisations and returns
 * whatever result the test sets for a reference. Webhook signatures use the real Paystack scheme.
 */
export class FakeProvider implements PaymentProvider {
  readonly name = "paystack";
  readonly results = new Map<string, ChargeResult>();
  readonly initialized: { reference: string; amountMinor: number; currency: string; split?: Record<string, unknown> }[] = [];
  readonly charges: string[] = [];
  readonly transfers: { reference: string; amountMinor: number }[] = [];
  readonly refunds: { reference: string; amountMinor: number }[] = [];
  private real = new Paystack();

  async initialize(i: { reference: string; amountMinor: number; currency: string; split?: Record<string, unknown> }) {
    this.initialized.push(i);
    return { checkoutUrl: `https://checkout.test/${i.reference}`, providerReference: i.reference };
  }
  async verify(reference: string): Promise<ChargeResult> {
    return this.results.get(reference) ?? { status: "pending", amountMinor: 0, currency: "KES", channel: null, feeMinor: null, failureReason: null, authorization: null };
  }
  async chargeAuthorization(i: { reference: string; amountMinor: number; currency: string }) {
    this.charges.push(i.reference);
    return this.verify(i.reference);
  }
  verifySignature(raw: string, headers: Headers) { return this.real.verifySignature(raw, headers); }
  parseWebhook(body: unknown) { return this.real.parseWebhook(body); }
  async refund(i: { reference: string; amountMinor: number }) { this.refunds.push(i); return { providerReference: `RF-${i.reference}`, status: "pending" as const }; }
  async createRecipient() { return "RCP_test"; }
  async transfer(i: { reference: string; amountMinor: number }) { this.transfers.push(i); return { providerReference: `TRF-${i.reference}`, status: "pending" as const }; }

  succeed(reference: string, amountMinor: number, extra: Partial<ChargeResult> = {}) {
    this.results.set(reference, { status: "succeeded", amountMinor, currency: "KES", channel: "mobile_money", feeMinor: 0, failureReason: null, authorization: null, ...extra });
  }
  fail(reference: string) {
    this.results.set(reference, { status: "failed", amountMinor: 0, currency: "KES", channel: null, feeMinor: null, failureReason: "Declined", authorization: null });
  }
}

export function installFakePayments(): FakeProvider {
  const p = new FakeProvider();
  setPaymentProvider(p);
  return p;
}
