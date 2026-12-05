import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input, TextArea } from "@/components/forms/ActionForm";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { financeSummary } from "@/server/admin/finance";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { effectiveRate } from "@/server/fx";
import { getSetting } from "@/server/settings";
import { buildPayoutsAction, disputeAction, fxClearAction, fxRateAction, issueRefundAction, payoutDecisionAction, refundDecisionAction } from "../../orders/actions";
import { commissionReport } from "@/server/admin/money-ops";
import { SCOPE_LABEL } from "@/server/commission";
import { liveKeys } from "@/server/payments/routing";
import { Select } from "@/components/forms/ActionForm";

export const metadata: Metadata = { title: "Finance · Admin", robots: { index: false } };

const sum = (rows: { currency: string; amount: number }[], ccy: string) => rows.filter((r) => r.currency === ccy).reduce((s, r) => s + Number(r.amount), 0);

async function Finance() {
  const viewer = await requireAdminPage("/admin/finance", "finance.view");
  const canManage = viewer.permissions.has("finance.manage");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [s, q, comm] = await Promise.all([
    financeSummary(monthStart, now),
    asService(async (sql) => ({
      refunds: await sql.query<{ id: string; number: string; amount_minor: number; currency: string; reason: string; status: string; created_at: Date; order_id: string | null; order_number: string | null; vo_number: string | null; booking_id: string | null; booking_number: string | null }>(
        `select r.id, r.number, r.amount_minor, r.currency, r.reason, r.status, r.created_at, r.order_id, o.number order_number, vo.number vo_number, r.booking_id, b.number booking_number
           from commerce.refunds r left join commerce.orders o on o.id = r.order_id left join commerce.vendor_orders vo on vo.id = r.vendor_order_id left join commerce.bookings b on b.id = r.booking_id
          where r.status in ('requested', 'approved', 'processing', 'failed') order by r.created_at`),
      payouts: await sql.query<{ id: string; number: string; amount_minor: number; recovered_minor: number; currency: string; status: string; created_at: Date; trading_name: string; account: string | null; orders: number; provider_reference: string | null }>(
        `select p.id, p.number, p.amount_minor, p.recovered_minor, p.currency, p.status, p.created_at, p.provider_reference, coalesce(v.trading_name, pr.display_name || ' (provider)') trading_name,
                coalesce((select case a.method when 'mpesa' then 'M-Pesa ' else 'Bank ' end || a.masked_number from vendor_payout_accounts a where a.vendor_id = p.vendor_id),
                         (select case a.method when 'mpesa' then 'M-Pesa ' else 'Bank ' end || a.masked_number from provider_payout_accounts a where a.provider_id = p.provider_id)) account,
                (select count(*)::int from commerce.vendor_orders where payout_id = p.id) + (select count(*)::int from commerce.bookings where payout_id = p.id) orders
           from commerce.payouts p left join vendors v on v.id = p.vendor_id left join providers pr on pr.id = p.provider_id where p.status in ('pending_approval', 'approved', 'processing') order by p.created_at`),
      fx: await Promise.all((await getSetting(sql, "fx.pairs")).map(async (pair) => {
        const [base, quote] = pair.split("/");
        return { pair, base, quote, eff: await effectiveRate(sql, base, quote) };
      })),
      overrides: await sql.query<{ base: string; quote: string; rate: string; set_at: Date; note: string | null }>("select base, quote, rate, set_at, note from fx_rates where is_active order by base, quote"),
      fxHistory: await sql.query<{ base: string; quote: string; rate: string; source: string; rate_time: Date; note: string | null }>(
        "select base, quote, rate, source, rate_time, note from fx_rate_history order by recorded_at desc, id desc limit 12"),
      disputes: await sql.query<{ id: string; number: string; source: string; amount_minor: number | null; currency: string | null; reason: string; status: string; created_at: Date; ref: string | null }>(
        `select d.id, d.number, d.source, d.amount_minor, d.currency, d.reason, d.status, d.created_at, coalesce(vo.number, o.number, b.number) ref
           from commerce.disputes d left join commerce.vendor_orders vo on vo.id = d.vendor_order_id left join commerce.orders o on o.id = d.order_id
           left join commerce.bookings b on b.id = d.booking_id where d.status in ('open', 'under_review') order by d.created_at`),
      settlement: {
        frequency: await getSetting(sql, "payouts.frequency"), weekday: await getSetting(sql, "payouts.weekday"), min: await getSetting(sql, "payouts.min_minor"),
        liveTransfers: !liveKeys() || (await getSetting(sql, "payouts.live_enabled")),
        split: await getSetting(sql, "payments.split_enabled"), controlled: await getSetting(sql, "payments.controlled_settlement_approved"),
        recoveries: await sql.query<{ currency: string; amount: number; n: number }>("select currency, sum(amount_minor)::bigint amount, count(*)::int n from commerce.recoveries where applied_payout_id is null group by currency"),
      },
      fxSettings: { provider: await getSetting(sql, "fx.provider"), margin: await getSetting(sql, "fx.margin_bps"), maxAge: await getSetting(sql, "fx.max_age_hours"), fallback: await getSetting(sql, "fx.fallback") },
    })),
    commissionReport(monthStart, now),
  ]);
  const st = q.settlement;
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const currencies = [...new Set([...s.gmv, ...s.bookings, ...s.ledger, ...s.owed].map((r) => r.currency))];
  const acct = (ccy: string, a: string) => sum(s.ledger.filter((r) => r.account === a), ccy);
  return (
    <>
      <h2 className="mb-3 font-semibold">This month <span className="font-normal text-ink-muted">({fmtDate(monthStart)} – today)</span></h2>
      {currencies.length === 0 && <Card className="mb-6"><p className="text-ink-muted">No payments recorded yet.</p></Card>}
      {currencies.map((c) => (
        <div key={c} className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="GMV (customer payments for orders)" value={money(sum(s.gmv, c), c)} note={`${s.gmv.find((g) => g.currency === c)?.orders ?? 0} paid orders`} />
          <Stat label="Vendor and provider earnings" value={money(acct(c, "vendor_payable") + acct(c, "provider_payable"), c)} note={`Vendors ${money(acct(c, "vendor_payable"), c)} · providers ${money(acct(c, "provider_payable"), c)} · bookings paid ${money(sum(s.bookings, c), c)}`} />
          <Stat label="Platform income" value={money(acct(c, "platform_commission") + acct(c, "subscription_revenue"), c)} note={`Commission ${money(acct(c, "platform_commission"), c)} · subscriptions ${money(acct(c, "subscription_revenue"), c)}`} />
          <Stat label="Owed to vendors and providers now" value={money(sum(s.owed, c), c)} note={`Paid out this month ${money(sum(s.payouts, c), c)} · refunds ${money(sum(s.refunds, c), c)} · fees ${money(-acct(c, "payment_fees"), c)}`} />
        </div>
      ))}

      <h2 className="mb-3 mt-8 font-semibold">Refunds</h2>
      <Table head={["Refund", "Order", "Amount", "Reason", "Status", ""]} empty="No refunds waiting."
        rows={q.refunds.map((r) => [
          <span key="n">{r.number}<span className="block text-[0.78rem] text-ink-muted">{fmtDateTime(r.created_at)}</span></span>,
          r.order_id ? <Link key="o" href={`/admin/orders/${r.order_id}`} className="hover:underline">{r.vo_number ?? r.order_number}</Link> : <Link key="o" href={`/admin/bookings?q=${r.booking_number}`} className="hover:underline">Booking {r.booking_number}</Link>,
          money(r.amount_minor, r.currency), <span key="r" className="line-clamp-3 max-w-xs text-[0.88rem]">{r.reason}</span>, <Status key="s" value={r.status} />,
          canManage && r.status === "requested" ? (
            <ActionForm key="a" action={refundDecisionAction} submit="Approve and send">
              <input type="hidden" name="refundId" value={r.id} /><input type="hidden" name="decision" value="approve" />
            </ActionForm>
          ) : canManage && (r.status === "approved") ? (
            <ActionForm key="a" action={refundDecisionAction} submit="Send refund"><input type="hidden" name="refundId" value={r.id} /><input type="hidden" name="decision" value="send" /></ActionForm>
          ) : null,
        ])} />
      {canManage && q.refunds.some((r) => r.status === "requested") && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[0.92rem] text-ink-muted hover:text-ink">Decline a refund request</summary>
          <ActionForm action={refundDecisionAction} submit="Decline request" submitVariant="secondary" className="mt-3 max-w-lg">
            <input type="hidden" name="decision" value="reject" />
            <label className="grid gap-1 text-[0.93rem]">Request
              <select name="refundId" className="h-11 rounded-[var(--radius-s)] border border-rule bg-surface px-3">
                {q.refunds.filter((r) => r.status === "requested").map((r) => <option key={r.id} value={r.id}>{r.number} · {money(r.amount_minor, r.currency)}</option>)}
              </select>
            </label>
            <TextArea label="Reason (sent to the customer)" name="note" rows={2} required />
          </ActionForm>
        </details>
      )}

      <h2 className="mb-1 mt-8 font-semibold">Payouts</h2>
      <p className="mb-3 max-w-3xl text-[0.9rem] text-ink-muted">
        Settlements are built {st.frequency === "daily" ? "every day" : `every ${DAYS[st.weekday]}`} (Nairobi time) from delivered orders, accepted custom items and completed bookings past their hold, with nothing under refund or dispute.
        Balances under {money(st.min, "KES")} roll over. {st.liveTransfers ? "Approving sends the transfer." : "Live transfers are off: approving records the decision; pay by bank or M-Pesa, then record the reference here."}
        {st.recoveries.map((r) => <span key={r.currency}> {r.n} recover{r.n > 1 ? "ies" : "y"} ({money(r.amount, r.currency)}) will be deducted from the next payouts.</span>)}
      </p>
      {canManage && <ActionForm action={buildPayoutsAction} submit="Build settlements now" submitVariant="secondary" className="mb-4" />}
      <Table head={["Payout", "Vendor", "Orders", "Amount", "Pays to", "Status", ""]} empty="No payouts waiting."
        rows={q.payouts.map((p) => [
          <span key="n">{p.number}<span className="block text-[0.78rem] text-ink-muted">{fmtDate(p.created_at)}</span></span>, p.trading_name, p.orders,
          <span key="m">{money(p.amount_minor, p.currency)}{Number(p.recovered_minor) > 0 && <span className="block text-[0.78rem] text-ink-muted">after {money(p.recovered_minor, p.currency)} recovered</span>}</span>,
          p.account ?? <span key="x" className="text-[#f6c77e]">No account yet</span>, <Status key="s" value={p.status} />,
          canManage && p.status === "pending_approval" ? (
            <div key="a" className="grid gap-2">
              <ActionForm action={payoutDecisionAction} submit={st.liveTransfers ? "Approve and send" : "Approve"}><input type="hidden" name="payoutId" value={p.id} /><input type="hidden" name="decision" value="approve" /></ActionForm>
              <details><summary className="cursor-pointer text-[0.85rem] text-ink-muted">Cancel</summary>
                <ActionForm action={payoutDecisionAction} submit="Cancel payout" submitVariant="secondary" className="mt-2">
                  <input type="hidden" name="payoutId" value={p.id} /><input type="hidden" name="decision" value="cancel" />
                  <Input label="Reason" name="reason" required />
                </ActionForm>
              </details>
            </div>
          ) : canManage && p.status === "approved" && !p.provider_reference ? (
            <ActionForm key="m" action={payoutDecisionAction} submit="Record payment">
              <input type="hidden" name="payoutId" value={p.id} /><input type="hidden" name="decision" value="record" />
              <Input label="Bank or M-Pesa reference" name="reference" required />
            </ActionForm>
          ) : null,
        ])} />

      <h2 className="mb-1 mt-8 font-semibold">Disputes and chargebacks</h2>
      <p className="mb-3 max-w-3xl text-[0.9rem] text-ink-muted">
        Card chargebacks arrive from Paystack; respond with evidence in the Paystack dashboard. While a dispute is open its payout is held.
        A lost chargeback takes back the seller&apos;s share (from their next payout if already paid) and the commission.
      </p>
      <Table head={["Dispute", "For", "Amount", "Reason", "Status", ""]} empty="No open disputes."
        rows={q.disputes.map((d) => [
          <span key="n">{d.number}<span className="block text-[0.78rem] text-ink-muted">{d.source === "provider" ? "Card chargeback" : "Recorded by BMTech"} · {fmtDate(d.created_at)}</span></span>,
          d.ref ?? "—", d.amount_minor != null ? money(d.amount_minor, d.currency!) : "—", <span key="r" className="line-clamp-3 max-w-xs text-[0.88rem]">{d.reason}</span>, <Status key="s" value={d.status} />,
          canManage ? (
            <ActionForm key="a" action={disputeAction} submit="Close dispute">
              <input type="hidden" name="op" value="resolve" /><input type="hidden" name="disputeId" value={d.id} />
              <Select label="Outcome" name="outcome" options={[{ value: "won", label: "Won: the money stays" }, { value: "lost", label: "Lost: the customer was repaid" }, { value: "closed", label: "Closed without a money decision" }]} />
              <Input label="How it was resolved" name="note" required />
            </ActionForm>
          ) : null,
        ])} />
      {canManage && (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <Card>
            <h3 className="mb-3 font-semibold">Record a dispute</h3>
            <ActionForm action={disputeAction} submit="Record dispute">
              <input type="hidden" name="op" value="open" />
              <Input label="Order part or booking number" name="reference" required hint="For example ORD-24-000123-1 or the booking number" />
              <TextArea label="What the customer disputes" name="reason" rows={2} required />
            </ActionForm>
          </Card>
          <Card>
            <h3 className="mb-3 font-semibold">Refund part or all of a payment</h3>
            <ActionForm action={issueRefundAction} submit="Send refund">
              <Input label="Order part or booking number" name="reference" required />
              <Input label="Amount" name="amount" inputMode="decimal" required hint="Up to what's left to refund. Commission is reversed in proportion." />
              <Input label="Reason (sent to the customer)" name="reason" required />
            </ActionForm>
          </Card>
        </div>
      )}

      <h2 className="mb-1 mt-8 font-semibold">Commission this month</h2>
      <p className="mb-3 max-w-3xl text-[0.9rem] text-ink-muted">
        By the rule applied when each item or booking was paid. Split payments: {st.split ? "on" : "off"}. Controlled settlement with live keys: {st.controlled ? "approved" : "not approved"}.
        Change these in <Link href="/admin/settings" className="underline">Settings</Link> (Super Admin).
      </p>
      <Table head={["Rule", "Rate", "Lines", "Charged on", "Commission"]} empty="No paid items or bookings this month."
        rows={comm.byRule.map((r) => [
          r.scope === "none" ? "No rule (0%)" : `${SCOPE_LABEL[r.scope] ?? r.scope}${r.target ? `: ${r.target}` : ""}`, r.bps == null ? "—" : `${r.bps / 100}%`, r.lines,
          money(r.base, r.currency), money(r.charged, r.currency)])} />
      {comm.reversed.map((r) => <p key={r.currency} className="mt-2 text-[0.9rem] text-ink-muted">Reversed by refunds this month: {money(r.amount, r.currency)}</p>)}

      <h2 className="mb-1 mt-8 font-semibold">Exchange rates</h2>
      <p className="mb-3 text-[0.9rem] text-ink-muted">
        Source: {q.fxSettings.provider === "manual" ? "manual only" : q.fxSettings.provider.replace(/_/g, " ")} · margin {q.fxSettings.margin / 100}% · automatic rates go stale after {q.fxSettings.maxAge} h, then {q.fxSettings.fallback === "block" ? "conversion stops" : "the last known rate is used"}.
        Change these in <Link href="/admin/settings" className="underline">Settings</Link>. A manual override always wins until you switch it off. Charges keep the rate they were made at.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid gap-4">
          <Table head={["Pair", "Rate in use", "Source", "As of"]} empty="No pairs configured."
            rows={q.fx.map((r) => [r.pair.replace("/", " → "), r.eff ? `1 ${r.base} = ${r.eff.rate} ${r.quote}` : <span key="n" className="text-[#f6c77e]">None — charges in {r.base} can’t be converted</span>,
              r.eff ? <span key="s">{r.eff.source}{r.eff.stale && <span className="block text-[0.78rem] text-[#f6c77e]">Stale</span>}</span> : "—", r.eff ? fmtDateTime(r.eff.at) : "—"])} />
          {q.overrides.length > 0 && (
            <Table head={["Override", "Reason", "Set", ""]} empty=""
              rows={q.overrides.map((o) => [`${o.base} → ${o.quote}: ${Number(o.rate)}`, o.note ?? "—", fmtDateTime(o.set_at),
                canManage ? <ActionForm key="c" action={fxClearAction} submit="Switch off" submitVariant="secondary"><input type="hidden" name="base" value={o.base} /><input type="hidden" name="quote" value={o.quote} /></ActionForm> : null])} />
          )}
        </div>
        {canManage && (
          <Card>
            <h3 className="mb-3 font-semibold">Set a manual override</h3>
            <ActionForm action={fxRateAction} submit="Save override">
              <div className="grid grid-cols-3 gap-3">
                <Input label="From" name="base" defaultValue="USD" maxLength={3} required />
                <Input label="To" name="quote" defaultValue="KES" maxLength={3} required />
                <Input label="Rate" name="rate" inputMode="decimal" required />
              </div>
              <Input label="Reason" name="note" required hint="For example the bank's rate today. Saved in the audit log." />
            </ActionForm>
          </Card>
        )}
      </div>
      <h3 className="mb-3 mt-6 font-semibold">Rate history</h3>
      <Table head={["Pair", "Rate", "Source", "Applies from", "Note"]} empty="No rates recorded yet."
        rows={q.fxHistory.map((h) => [`${h.base} → ${h.quote}`, Number(h.rate), h.source, fmtDateTime(h.rate_time), h.note ?? "—"])} />
    </>
  );
}

export default function FinancePage() {
  return <><PageTitle>Finance</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Finance /></Suspense></>;
}
