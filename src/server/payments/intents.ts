import "server-only";
import { paystackSplit, type Route, type RouteDecision, type SplitShare } from "./routing";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { paymentProvider, PaymentConfigError, type ChargeResult } from "./provider";

export type Purpose = "order" | "subscription" | "booking";

export interface Intent {
  id: string;
  reference: string;
  purpose: Purpose;
  purpose_id: string;
  route: Route;
  split: SplitShare[] | null;
  user_id: string;
  amount_minor: number;
  currency: string;
  provider: string;
  status: "created" | "pending" | "succeeded" | "failed" | "cancelled" | "expired";
  checkout_url: string | null;
}

/** What happens when a payment for a purpose settles. Registered by each domain module. */
export interface PurposeHandler {
  succeeded(sql: Sql, intent: Intent, result: ChargeResult): Promise<void>;
  failed(sql: Sql, intent: Intent, reason: string): Promise<void>;
}
const handlers = new Map<Purpose, PurposeHandler>();
export const registerPurpose = (p: Purpose, h: PurposeHandler) => void handlers.set(p, h);

export async function createIntent(sql: Sql, input: { purpose: Purpose; purposeId: string; userId: string; amountMinor: number; currency: string; route: RouteDecision }): Promise<Intent> {
  // One open intent per purpose: retrying checkout cancels the previous attempt.
  await sql.query(
    "update commerce.payment_intents set status = 'cancelled' where purpose = $1 and purpose_id = $2 and status in ('created', 'pending')",
    [input.purpose, input.purposeId],
  );
  return (await one<Intent>(
    sql,
    `insert into commerce.payment_intents (purpose, purpose_id, user_id, amount_minor, currency, provider, route, split)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [input.purpose, input.purposeId, input.userId, input.amountMinor, input.currency, paymentProvider().name, input.route.route, input.route.split ? JSON.stringify(input.route.split) : null],
  ))!;
}

/** Ask the provider for a hosted checkout. Network work happens outside any database transaction. */
export async function startCheckout(intent: Intent, email: string): Promise<string> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  let init;
  try {
    init = await paymentProvider().initialize({
      reference: intent.reference,
      amountMinor: intent.amount_minor,
      currency: intent.currency,
      email,
      callbackUrl: `${site}/payments/return?reference=${encodeURIComponent(intent.reference)}`,
      metadata: { purpose: intent.purpose, purpose_id: intent.purpose_id, route: intent.route },
      split: intent.route === "split" && intent.split ? paystackSplit(intent.split) : undefined,
    });
  } catch (err) {
    await asService(async (sql) => {
      await sql.query("update commerce.payment_intents set status = 'failed', failure_reason = $2 where id = $1", [intent.id, "checkout_init_failed"]);
      // A booking whose checkout never opened shouldn't keep the slot from other customers.
      if (intent.purpose === "booking") {
        const b = await sql.query("update commerce.bookings set status = 'expired', hold_expires_at = now() where id = $1 and status = 'held' returning id", [intent.purpose_id]);
        if (b.length) await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, note) values ($1, 'held', 'expired', 'Checkout could not start')", [intent.purpose_id]);
      }
    });
    if (err instanceof PaymentConfigError) throw new UserError(err.message);
    console.error(err);
    throw new UserError("The payment service didn't respond. Nothing was charged; please try again.");
  }
  await asService((sql) =>
    sql.query("update commerce.payment_intents set status = 'pending', provider_reference = $2, checkout_url = $3 where id = $1 and status = 'created'", [intent.id, init.providerReference, init.checkoutUrl]),
  );
  return init.checkoutUrl;
}

/**
 * The single place a payment outcome is applied. Called from the webhook, the return page (after a
 * server-side verify) and reconciliation — never from browser data. Idempotent and amount-checked.
 */
export async function applyResult(reference: string, result: ChargeResult, source: string): Promise<{ applied: boolean; status: Intent["status"] | "unknown" }> {
  return asService(async (sql) => {
    const intent = await one<Intent>(sql, "select * from commerce.payment_intents where reference = $1 for update", [reference]);
    if (!intent) return { applied: false, status: "unknown" };
    await sql.query("update commerce.payment_intents set last_checked_at = now() where id = $1", [intent.id]);
    if (intent.status === "succeeded" || intent.status === "failed") return { applied: false, status: intent.status };
    if (result.status === "pending") return { applied: false, status: intent.status };
    const handler = handlers.get(intent.purpose);
    if (!handler) throw new Error(`No payment handler for ${intent.purpose}`);
    if (result.status === "succeeded") {
      if (result.amountMinor !== intent.amount_minor || result.currency.toUpperCase() !== intent.currency) {
        // Never accept a different amount or currency than was asked for.
        await sql.query("update commerce.payment_intents set status = 'failed', failure_reason = $2 where id = $1", [intent.id, `amount_mismatch:${result.amountMinor}${result.currency}`]);
        await handler.failed(sql, intent, "amount_mismatch");
        return { applied: true, status: "failed" };
      }
      // A late success for an intent we had cancelled or expired is still money received: apply it.
      await sql.query(
        "update commerce.payment_intents set status = 'succeeded', succeeded_at = now(), channel = $2, provider_fee_minor = $3, failure_reason = $4 where id = $1",
        [intent.id, result.channel, result.feeMinor, intent.status === "created" || intent.status === "pending" ? null : `late_success_after_${intent.status}:${source}`],
      );
      await handler.succeeded(sql, { ...intent, status: "succeeded" }, result);
      return { applied: true, status: "succeeded" };
    }
    if (intent.status === "cancelled" || intent.status === "expired") return { applied: false, status: intent.status };
    await sql.query("update commerce.payment_intents set status = 'failed', failure_reason = $2 where id = $1", [intent.id, result.failureReason ?? "failed"]);
    await handler.failed(sql, intent, result.failureReason ?? "failed");
    return { applied: true, status: "failed" };
  });
}

/** Re-check intents the provider never told us about (lost webhooks). Run by the scheduler. */
export async function reconcilePending(olderThanMinutes = 10, limit = 50): Promise<{ checked: number; applied: number }> {
  const stale = await asService((sql) =>
    sql.query<{ reference: string }>(
      `select reference from commerce.payment_intents where status = 'pending' and created_at < now() - make_interval(mins => $1)
        and (last_checked_at is null or last_checked_at < now() - interval '5 minutes') order by created_at limit $2`,
      [olderThanMinutes, limit],
    ),
  );
  let applied = 0;
  for (const { reference } of stale) {
    try {
      const result = await paymentProvider().verify(reference);
      if ((await applyResult(reference, result, "reconcile")).applied) applied++;
      else await asService((sql) => sql.query("update commerce.payment_intents set last_checked_at = now() where reference = $1", [reference]));
    } catch (err) {
      console.error("reconcile", reference, err);
    }
  }
  return { checked: stale.length, applied };
}
