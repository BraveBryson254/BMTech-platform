import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import "@/server/payments/handlers";
import { applyResult } from "@/server/payments/intents";
import { paymentProvider } from "@/server/payments/provider";

export const metadata: Metadata = { title: "Payment status", robots: { index: false } };
type Props = { searchParams: Promise<{ reference?: string }> };

const NEXT: Record<string, { href: string; label: string }> = {
  subscription: { href: "/vendor/subscription", label: "Back to your subscription" },
  order: { href: "/account/orders", label: "View your orders" },
  booking: { href: "/account/bookings", label: "View your bookings" },
};

/**
 * Where the payment page sends the customer back. The browser's arrival proves nothing:
 * we ask the provider directly, then apply the verified result (the webhook may already have).
 */
async function Status({ searchParams }: Props) {
  const viewer = await requireViewer("/account");
  const reference = (await searchParams).reference?.slice(0, 64) ?? "";
  const intent = await asService((sql) =>
    one<{ purpose: string; status: string; amount_minor: number; currency: string; user_id: string }>(
      sql, "select purpose, status, amount_minor, currency, user_id from commerce.payment_intents where reference = $1", [reference]));
  if (!intent || intent.user_id !== viewer.id) return <p>We couldn’t find that payment.</p>;
  let status = intent.status;
  if (status === "pending" || status === "created") {
    try {
      const r = await applyResult(reference, await paymentProvider().verify(reference), "return");
      if (r.status !== "unknown") status = r.status;
    } catch (err) {
      console.error("return verify", err);
    }
  }
  const next = NEXT[intent.purpose];
  const copy = {
    succeeded: { title: "Payment confirmed", body: `${money(intent.amount_minor, intent.currency)} was received.` },
    failed: { title: "Payment didn’t go through", body: "You haven’t been charged. You can try again." },
  }[status as "succeeded" | "failed"] ?? { title: "Waiting for confirmation", body: "M-Pesa and card payments can take a minute to confirm. This page doesn’t mark anything paid by itself; we’ll notify you as soon as the payment provider confirms." };
  return (
    <div className="grid gap-4">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold">{copy.title}</h1>
      <p className="text-ink-muted">{copy.body}</p>
      <p className="text-[0.85rem] text-ink-muted">Reference {reference}</p>
      <div className="flex gap-3">
        {next && <Link href={next.href} className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">{next.label}</Link>}
        {status !== "succeeded" && status !== "failed" && <Link href={`/payments/return?reference=${encodeURIComponent(reference)}`} className="inline-flex min-h-12 items-center rounded-full border border-rule px-6 font-semibold">Check again</Link>}
      </div>
    </div>
  );
}

export default function PaymentReturnPage(props: Props) {
  return <Container className="max-w-[640px] pb-24 pt-16"><Suspense fallback={<p className="text-ink-muted">Checking your payment…</p>}><Status {...props} /></Suspense></Container>;
}
