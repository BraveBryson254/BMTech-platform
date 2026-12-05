import "server-only";
import { one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { getSetting } from "@/server/settings";

/**
 * Payment routing (ADR-014). Decides, on the server, how a payment is collected:
 *  - platform:   BMTech's own revenue (subscriptions).
 *  - split:      Paystack sends each vendor's share to their subaccount at settlement (standard, fixed-price goods).
 *  - controlled: BMTech collects and releases to the vendor or provider after delivery, completion or acceptance
 *                (custom items, accepted quotations, bookings, and any split that isn't possible).
 * Controlled settlement means BMTech holds customer money for a while, which needs Paystack and legal confirmation:
 * with live keys it is refused until `payments.controlled_settlement_approved` is on. Test keys always work.
 */
export type Route = "platform" | "controlled" | "split";
export type RouteKind = "order_fixed" | "order_quote" | "booking" | "subscription";
export interface SplitShare { vendorId: string; subaccount: string; shareMinor: number }
export interface RouteDecision { route: Route; split: SplitShare[] | null; reason: string }

export const liveKeys = () => (process.env.PAYSTACK_SECRET_KEY ?? "").startsWith("sk_live_");

/** Shares are what each vendor is owed for the order (items + delivery − commission). Fees are borne by BMTech's account. */
export async function decideRoute(sql: Sql, kind: RouteKind, shares: { vendorId: string; netMinor: number; custom: boolean }[] = []): Promise<RouteDecision> {
  if (kind === "subscription") return { route: "platform", split: null, reason: "Subscription revenue" };
  const preferred = (await getSetting(sql, "payments.routes"))[kind] ?? "controlled";
  let reason = "Settled after delivery or completion";
  if (preferred === "split" && kind === "order_fixed") {
    const why = await splitBlocker(sql, shares);
    if (!why) {
      const codes = await sql.query<{ vendor_id: string; code: string }>(
        "select vendor_id, paystack_subaccount_code code from vendor_payout_accounts where vendor_id = any($1::uuid[])", [shares.map((s) => s.vendorId)]);
      const byVendor = new Map(codes.map((c) => [c.vendor_id, c.code]));
      return { route: "split", split: shares.map((s) => ({ vendorId: s.vendorId, subaccount: byVendor.get(s.vendorId)!, shareMinor: s.netMinor })), reason: "Split at payment" };
    }
    reason = `Split not possible: ${why}`;
  }
  if (liveKeys() && !(await getSetting(sql, "payments.controlled_settlement_approved"))) {
    throw new UserError("This purchase can't be paid online yet. BMTech is finalising how these payments are settled; please contact us to arrange it.");
  }
  return { route: "controlled", split: null, reason };
}

async function splitBlocker(sql: Sql, shares: { vendorId: string; netMinor: number; custom: boolean }[]): Promise<string | null> {
  if (!(await getSetting(sql, "payments.split_enabled"))) return "split payments are switched off";
  if (!shares.length) return "nothing to split";
  if (shares.some((s) => s.custom)) return "custom-made items are settled after acceptance";
  const missing = await one<{ n: number }>(
    sql, "select count(*)::int n from unnest($1::uuid[]) v(id) where not exists (select 1 from vendor_payout_accounts a where a.vendor_id = v.id and a.paystack_subaccount_code is not null)",
    [shares.map((s) => s.vendorId)]);
  if (missing!.n) return "a vendor has no Paystack subaccount";
  return null;
}

/** Paystack dynamic split payload: flat shares in subunits; BMTech's account bears the fees so the ledger stays exact. */
export function paystackSplit(split: SplitShare[]) {
  return { type: "flat", bearer_type: "account", subaccounts: split.map((s) => ({ subaccount: s.subaccount, share: s.shareMinor })) };
}
