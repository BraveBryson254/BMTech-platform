import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertProviderMember, assertVendorMember, requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { encryptJson, decryptJson } from "@/server/crypto";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { adminsWith, notify, providerMembers, vendorMembers } from "@/server/notifications/notify";
import { onProviderEvent } from "@/server/payments/events";
import { post } from "@/server/payments/ledger";
import { paymentProvider } from "@/server/payments/provider";
import { getSetting } from "@/server/settings";
import { liveKeys } from "@/server/payments/routing";
import { optionalText, parseForm, phone, text } from "@/server/validation";
import { money } from "@/lib/format";

const accountSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("mpesa"), accountName: text(2, 120, "Account name"), number: phone, bankCode: optionalText(20) }),
  z.object({ method: z.literal("bank"), accountName: text(2, 120, "Account name"), number: z.string().trim().regex(/^\d{6,20}$/, "Enter the account number, digits only."), bankCode: text(2, 20, "Bank code") }),
]);

const mask = (n: string) => `${"•".repeat(Math.max(0, n.length - 4))}${n.slice(-4)}`;

type Party = { kind: "vendor" | "provider"; id: string };
const T = {
  vendor: { accounts: "vendor_payout_accounts", key: "vendor_id", owners: "vendors", members: vendorMembers, link: "/vendor/payouts" },
  provider: { accounts: "provider_payout_accounts", key: "provider_id", owners: "providers", members: providerMembers, link: "/provider/payouts" },
} as const;

/** Save where a vendor or provider is paid. Full details are encrypted; changing them notifies every member. */
export async function savePayoutAccount(viewer: Viewer, vendorId: string, data: FormData, kind: Party["kind"] = "vendor"): Promise<void> {
  if (kind === "vendor") assertVendorMember(viewer, vendorId);
  else assertProviderMember(viewer, vendorId);
  const t = T[kind];
  const input = parseForm(accountSchema, data);
  await asService(async (sql) => {
    const owner = await one(sql, `select 1 from ${t.owners} where id = $1 and owner_user_id = $2`, [vendorId, viewer.id]);
    if (!owner) throw new UserError("Only the owner can change payout details.");
    await sql.query(
      `insert into ${t.accounts} (${t.key}, method, account_name, masked_number, bank_code, details_encrypted, provider_recipient_code)
       values ($1, $2, $3, $4, $5, $6, null)
       on conflict (${t.key}) do update set method = excluded.method, account_name = excluded.account_name, masked_number = excluded.masked_number,
         bank_code = excluded.bank_code, details_encrypted = excluded.details_encrypted, provider_recipient_code = null, updated_at = now()`,
      [vendorId, input.method, input.accountName, mask(input.number), input.bankCode ?? null, encryptJson({ number: input.number })],
    );
    await notify(sql, await t.members(sql, vendorId), { template: "payout_account.changed", title: "Payout details changed", body: `Payouts now go to ${input.method === "mpesa" ? "M-Pesa" : "bank"} ${mask(input.number)}. If this wasn't you, contact BMTech immediately.`, link: t.link });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "payout_account.saved", targetType: kind, targetId: vendorId, after: { method: input.method, masked: mask(input.number) } });
  });
}

/** Is today a settlement day? Weekly runs happen on the configured weekday in Nairobi time. */
export async function isSettlementDay(sql: Sql, now: Date): Promise<boolean> {
  if ((await getSetting(sql, "payouts.frequency")) === "daily") return true;
  const day = new Date(now.getTime() + 3 * 3600_000).getUTCDay(); // Africa/Nairobi is UTC+3 all year
  return day === (await getSetting(sql, "payouts.weekday"));
}

const OPEN_REFUND = "('requested', 'approved', 'processing')";
const OPEN_DISPUTE = "('open', 'under_review')";

/**
 * Build settlements awaiting finance approval. Eligible:
 *  - vendor parts: delivered and past the hold; custom-made or quoted items accepted by the customer; collected by
 *    BMTech (not split); no open refund or dispute. Partial refunds reduce the amount.
 *  - bookings: completed, past the service hold, no open refund or dispute.
 * Outstanding recoveries are deducted. Totals under the minimum roll over to the next run.
 * The daily job only builds on settlement days; finance can build at any time with `force`.
 */
export async function buildPayouts(now = new Date(), opts: { force?: boolean } = {}): Promise<number> {
  return asService(async (sql) => {
    if (!opts.force && !(await isSettlementDay(sql, now))) return 0;
    const [holdDays, serviceHold, min] = [await getSetting(sql, "payouts.hold_days_after_delivery"), await getSetting(sql, "payouts.hold_days_after_service"), await getSetting(sql, "payouts.min_minor")];
    const vendorRows = await sql.query<{ party: string; currency: string; ids: string[]; amount: number }>(
      `select vo.vendor_id party, o.currency, array_agg(vo.id) ids,
              sum(vo.vendor_net_minor - coalesce((select sum(f.net_reversed_minor) from commerce.refunds f where f.vendor_order_id = vo.id and f.status = 'completed'), 0))::bigint amount
         from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id
        where vo.fulfilment_status = 'delivered' and vo.payout_id is null and vo.settled_via = 'payout'
          and o.payment_status in ('paid', 'partially_refunded')
          and vo.delivered_at <= $1::timestamptz - make_interval(days => $2)
          and (vo.customer_accepted_at is not null or not (o.source = 'quote' or exists (
                select 1 from commerce.order_items i join products p on p.id = i.product_id join categories c on c.id = p.category_id
                 where i.vendor_order_id = vo.id and (c.slug like 'custom-%' or p.attributes->>'build' = 'Custom-made'))))
          and not exists (select 1 from commerce.refunds r where r.vendor_order_id = vo.id and r.status in ${OPEN_REFUND})
          and not exists (select 1 from commerce.disputes d where (d.vendor_order_id = vo.id or (d.vendor_order_id is null and d.order_id = vo.order_id)) and d.status in ${OPEN_DISPUTE})
        group by vo.vendor_id, o.currency`,
      [now, holdDays],
    );
    const providerRows = await sql.query<{ party: string; currency: string; ids: string[]; amount: number }>(
      `select b.provider_id party, b.currency, array_agg(b.id) ids,
              sum(b.price_minor - b.commission_minor - coalesce((select sum(f.net_reversed_minor) from commerce.refunds f where f.booking_id = b.id and f.status = 'completed'), 0))::bigint amount
         from commerce.bookings b
        where b.status = 'completed' and b.payment_status in ('paid', 'partially_refunded') and b.payout_id is null
          and upper(b.slot) <= $1::timestamptz - make_interval(days => $2)
          and not exists (select 1 from commerce.refunds r where r.booking_id = b.id and r.status in ${OPEN_REFUND})
          and not exists (select 1 from commerce.disputes d where d.booking_id = b.id and d.status in ${OPEN_DISPUTE})
        group by b.provider_id, b.currency`,
      [now, serviceHold],
    );
    let made = 0;
    for (const [kind, rows] of [["vendor", vendorRows], ["provider", providerRows]] as const) {
      const col = kind === "vendor" ? "vendor_id" : "provider_id";
      for (const g of rows) {
        const rec = await sql.query<{ id: string; amount_minor: number }>(
          `select id, amount_minor from commerce.recoveries where ${col} = $1 and currency = $2 and applied_payout_id is null order by created_at for update`, [g.party, g.currency]);
        const owed = rec.reduce((s, r) => s + Number(r.amount_minor), 0);
        const amount = Number(g.amount) - owed;
        if (amount < Math.max(1, min)) continue; // below the minimum (or nothing left after recoveries): rolls over
        const p = (await one<{ id: string }>(sql, `insert into commerce.payouts (${col}, amount_minor, currency, recovered_minor) values ($1, $2, $3, $4) returning id`, [g.party, amount, g.currency, owed]))!;
        await sql.query(`update ${kind === "vendor" ? "commerce.vendor_orders" : "commerce.bookings"} set payout_id = $1 where id = any($2::uuid[])`, [p.id, g.ids]);
        if (rec.length) await sql.query("update commerce.recoveries set applied_payout_id = $1 where id = any($2::uuid[])", [p.id, rec.map((r) => r.id)]);
        made++;
      }
    }
    if (made) await notify(sql, await adminsWith(sql, "finance.manage"), { template: "payouts.ready", title: `${made} payout${made > 1 ? "s" : ""} to approve`, body: "Delivered orders and completed bookings have passed the hold period.", link: "/admin/finance" });
    return made;
  });
}

/** Finance builds a settlement run outside the schedule. */
export async function buildPayoutsNow(): Promise<number> {
  const admin = await requirePermission("finance.manage");
  const n = await buildPayouts(new Date(), { force: true });
  await asService((sql) => audit(sql, { actorId: admin.id, action: "payouts.build", targetType: "payout", targetId: null, after: { made: n } }));
  return n;
}

async function release(sql: Sql, payoutId: string) {
  await sql.query("update commerce.vendor_orders set payout_id = null where payout_id = $1", [payoutId]);
  await sql.query("update commerce.bookings set payout_id = null where payout_id = $1", [payoutId]);
  await sql.query("update commerce.recoveries set applied_payout_id = null where applied_payout_id = $1", [payoutId]);
}

const partyOf = (p: { vendor_id: string | null; provider_id: string | null }): Party =>
  p.vendor_id ? { kind: "vendor", id: p.vendor_id } : { kind: "provider", id: p.provider_id! };

/** Finance approves a payout; the transfer is started with the provider. Refused for vendors that aren't in good standing. */
export async function approvePayout(payoutId: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  const p = await asService(async (sql) => {
    const head = await one<{ vendor_id: string | null; provider_id: string | null }>(sql, "select vendor_id, provider_id from commerce.payouts where id = $1 and status = 'pending_approval' for update", [payoutId]);
    if (!head) throw new UserError("Only payouts awaiting approval can be approved.");
    const party = partyOf(head);
    const t = T[party.kind];
    const row = (await one<{ amount_minor: number; currency: string; number: string; standing: string; method: string | null; account_name: string; bank_code: string | null; details: Buffer | null; code: string | null }>(
      sql,
      `select p.amount_minor, p.currency, p.number, ${party.kind === "vendor" ? "o.status" : "o.verification_status"} standing,
              a.method, a.account_name, a.bank_code, a.details_encrypted details, a.provider_recipient_code code
         from commerce.payouts p join ${t.owners} o on o.id = $2 left join ${t.accounts} a on a.${t.key} = $2
        where p.id = $1`,
      [payoutId, party.id],
    ))!;
    const bad = party.kind === "vendor" ? row.standing !== "approved" : ["suspended", "rejected"].includes(row.standing);
    if (bad) throw new UserError(`This ${party.kind} isn't in good standing; resolve that before paying out.`);
    if (!row.method || !row.details) throw new UserError(`The ${party.kind} hasn't added payout details yet.`);
    // Re-check that nothing in the batch picked up a refund since it was built.
    const refunded = party.kind === "vendor"
      ? await one(sql, "select 1 from commerce.vendor_orders vo join commerce.refunds r on r.vendor_order_id = vo.id where vo.payout_id = $1 and r.status not in ('rejected', 'failed')", [payoutId])
      : await one(sql, "select 1 from commerce.bookings b join commerce.refunds r on r.booking_id = b.id where b.payout_id = $1 and r.status not in ('rejected', 'failed')", [payoutId]);
    if (refunded) throw new UserError("Something in this payout now has a refund. Cancel the payout so it can be rebuilt.");
    const disputed = party.kind === "vendor"
      ? await one(sql, "select 1 from commerce.vendor_orders vo join commerce.disputes d on d.vendor_order_id = vo.id or (d.vendor_order_id is null and d.order_id = vo.order_id) where vo.payout_id = $1 and d.status in ('open', 'under_review')", [payoutId])
      : await one(sql, "select 1 from commerce.bookings b join commerce.disputes d on d.booking_id = b.id where b.payout_id = $1 and d.status in ('open', 'under_review')", [payoutId]);
    if (disputed) throw new UserError("Something in this payout is under dispute. Cancel the payout so it can be rebuilt once the dispute closes.");
    await sql.query("update commerce.payouts set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [payoutId, admin.id]);
    await audit(sql, { actorId: admin.id, action: "payout.approved", targetType: "payout", targetId: payoutId, after: { amount: row.amount_minor, currency: row.currency } });
    return { ...row, party, send: !liveKeys() || (await getSetting(sql, "payouts.live_enabled")) };
  });
  // Real transfers wait for BMTech's approval of the provider and legal arrangements; until then approval is recorded
  // and finance pays by hand, then records the reference.
  if (!p.send) return;
  const provider = paymentProvider();
  try {
    let code = p.code;
    if (!code) {
      const { number } = decryptJson<{ number: string }>(Buffer.from(p.details!));
      code = await provider.createRecipient({ method: p.method as "mpesa" | "bank", name: p.account_name, accountNumber: number, bankCode: p.bank_code, currency: p.currency });
      const t = T[p.party.kind];
      await asService((sql) => sql.query(`update ${t.accounts} set provider_recipient_code = $2 where ${t.key} = $1`, [p.party.id, code]));
    }
    const res = await provider.transfer({ reference: payoutId, recipientCode: code, amountMinor: p.amount_minor, currency: p.currency, reason: `BMTech payout ${p.number}` });
    await asService(async (sql) => {
      await sql.query("update commerce.payouts set status = 'processing', provider_reference = $2 where id = $1 and status = 'approved'", [payoutId, res.providerReference]);
      if (res.status === "success") await markPaid(sql, payoutId);
      if (res.status === "failed") await markFailed(sql, payoutId, "Rejected by the payment provider");
    });
  } catch (err) {
    await asService((sql) => sql.query("update commerce.payouts set status = 'pending_approval', approved_by = null, approved_at = null where id = $1 and status = 'approved'", [payoutId]));
    throw err;
  }
}

/** Record a payout paid outside the platform (bank or M-Pesa by hand) while live transfers are off. */
export async function recordManualPayout(payoutId: string, reference: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  if (reference.trim().length < 4) throw new UserError("Enter the bank or M-Pesa reference.", { reference: "Required." });
  await asService(async (sql) => {
    const p = await one(sql, "update commerce.payouts set status = 'processing', provider_reference = $2 where id = $1 and status = 'approved' returning id", [payoutId, `manual:${reference.trim()}`]);
    if (!p) throw new UserError("Only approved payouts that weren't sent automatically can be recorded.");
    await markPaid(sql, payoutId);
    await audit(sql, { actorId: admin.id, action: "payout.recorded_manual", targetType: "payout", targetId: payoutId, after: { reference: reference.trim() } });
  });
}

export async function cancelPayout(payoutId: string, reason: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  if (!reason.trim()) throw new UserError("Give a reason.", { reason: "Required." });
  await asService(async (sql) => {
    const p = await one(sql, "update commerce.payouts set status = 'cancelled', failure_reason = $2 where id = $1 and status in ('pending_approval', 'approved') and provider_reference is null returning id", [payoutId, reason]);
    if (!p) throw new UserError("Only payouts that haven't been sent can be cancelled.");
    await release(sql, payoutId);
    await audit(sql, { actorId: admin.id, action: "payout.cancelled", targetType: "payout", targetId: payoutId, reason });
  });
}

async function markPaid(sql: Sql, payoutId: string) {
  const p = await one<{ vendor_id: string | null; provider_id: string | null; amount_minor: number; currency: string; number: string }>(
    sql, "update commerce.payouts set status = 'paid' where id = $1 and status = 'processing' returning vendor_id, provider_id, amount_minor, currency, number", [payoutId]);
  if (!p) return;
  const party = partyOf(p);
  await post(sql, [
    party.kind === "vendor"
      ? { account: "vendor_payable", amountMinor: p.amount_minor, vendorId: party.id }
      : { account: "provider_payable", amountMinor: p.amount_minor, providerId: party.id },
    { account: "provider_clearing", amountMinor: -p.amount_minor },
  ], { type: "payout", id: payoutId, currency: p.currency, memo: p.number });
  await notify(sql, await T[party.kind].members(sql, party.id), { template: "payout.paid", title: `Payout ${p.number} sent`, body: `${money(p.amount_minor, p.currency)} has been sent to your payout account.`, link: T[party.kind].link });
}

async function markFailed(sql: Sql, payoutId: string, reason: string) {
  const p = await one<{ vendor_id: string | null; provider_id: string | null; number: string }>(
    sql, "update commerce.payouts set status = 'failed', failure_reason = $2 where id = $1 and status in ('approved', 'processing') returning vendor_id, provider_id, number", [payoutId, reason]);
  if (!p) return;
  const party = partyOf(p);
  await release(sql, payoutId); // the orders or bookings become eligible again for the next run
  await notify(sql, await T[party.kind].members(sql, party.id), { template: "payout.failed", title: `Payout ${p.number} failed`, body: "Check your payout details. It will be retried with the next payout run.", link: T[party.kind].link });
  await notify(sql, await adminsWith(sql, "finance.manage"), { template: "payout.failed", title: `Payout ${p.number} failed`, body: reason, link: "/admin/finance" });
}

// The transfer reference we send is the payout id.
const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
onProviderEvent("transfer.success", async (ref) => (isUuid(ref) ? asService(async (sql) => (await markPaid(sql, ref), "payout:paid")) : "noop"));
for (const type of ["transfer.failed", "transfer.reversed"]) {
  onProviderEvent(type, async (ref) => (isUuid(ref) ? asService(async (sql) => (await markFailed(sql, ref, type.replace("transfer.", "Transfer ")), "payout:failed")) : "noop"));
}
