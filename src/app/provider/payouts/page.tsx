import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input, Select } from "@/components/forms/ActionForm";
import { fmtDate, money } from "@/lib/format";
import { asService, one } from "@/server/db";
import { getSetting } from "@/server/settings";
import { requireProviderPage } from "@/server/providers/queries";
import { providerPayoutAccountAction } from "../actions";

export const metadata: Metadata = { title: "Earnings & payouts · Provider", robots: { index: false } };

async function Payouts() {
  const { provider } = await requireProviderPage("/provider/payouts");
  const d = await asService(async (sql) => ({
    states: await sql.query<{ currency: string; state: string; amount: number }>(
      `select b.currency, case when p.status = 'paid' then 'paid' when p.status is not null then 'in_payout' when b.status = 'completed' then 'on_hold' else 'upcoming' end state,
              sum(b.price_minor - b.commission_minor)::bigint amount
         from commerce.bookings b left join commerce.payouts p on p.id = b.payout_id
        where b.provider_id = $1 and b.payment_status = 'paid' and b.status in ('pending_confirmation', 'confirmed', 'completed') group by 1, 2`, [provider.id]),
    payouts: await sql.query<{ number: string; amount_minor: number; currency: string; status: string; created_at: Date; failure_reason: string | null }>(
      "select number, amount_minor, currency, status, created_at, failure_reason from commerce.payouts where provider_id = $1 order by created_at desc limit 50", [provider.id]),
    account: await one<{ method: string; account_name: string; masked_number: string; bank_code: string | null }>(sql, "select method, account_name, masked_number, bank_code from provider_payout_accounts where provider_id = $1", [provider.id]),
    hold: await getSetting(sql, "payouts.hold_days_after_service"),
  }));
  const ccys = [...new Set(d.states.map((s) => s.currency))];
  const LABELS = [["upcoming", "Booked, not yet done"], ["on_hold", "Completed, on hold"], ["in_payout", "In a payout"], ["paid", "Paid out"]];
  return (
    <>
      {ccys.length === 0 ? <Card className="mb-6"><p className="text-ink-muted">No paid bookings yet.</p></Card> : ccys.map((c) => (
        <div key={c} className="mb-6 grid gap-3 sm:grid-cols-4">{LABELS.map(([k, l]) => <Stat key={k} label={l} value={money(d.states.find((s) => s.currency === c && s.state === k)?.amount ?? 0, c)} />)}</div>
      ))}
      <p className="mb-8 text-[0.88rem] text-ink-muted">You receive the booking price less any BMTech commission (currently none). Earnings become payable {d.hold} days after a booking is completed, if no refund is open, and are sent once BMTech approves the payout.</p>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Table head={["Payout", "Date", "Amount", "Status"]} empty="No payouts yet."
          rows={d.payouts.map((p) => [p.number, fmtDate(p.created_at), money(p.amount_minor, p.currency), <span key="s"><Status value={p.status} />{p.failure_reason && <span className="block text-[0.8rem] text-ink-muted">{p.failure_reason}</span>}</span>])} />
        <Card>
          <h2 className="font-semibold">Payout account</h2>
          {d.account ? <p className="mt-2">{d.account.method === "mpesa" ? "M-Pesa" : `Bank (${d.account.bank_code})`} {d.account.masked_number}<span className="block text-ink-muted">{d.account.account_name}</span></p> : <p className="mt-2 text-[#f6c77e]">Add a payout account so BMTech can pay you.</p>}
          {provider.is_owner ? (
            <ActionForm action={providerPayoutAccountAction} submit={d.account ? "Replace payout account" : "Save payout account"} className="mt-5">
              <Select label="Method" name="method" options={[{ value: "mpesa", label: "M-Pesa" }, { value: "bank", label: "Bank account" }]} defaultValue={d.account?.method ?? "mpesa"} />
              <Input label="Account name" name="accountName" required />
              <Input label="M-Pesa number or bank account number" name="number" inputMode="numeric" required />
              <Input label="Bank code" name="bankCode" optional hint="Banks only" />
            </ActionForm>
          ) : <p className="mt-4 text-[0.88rem] text-ink-muted">Only the profile owner can change payout details.</p>}
        </Card>
      </div>
    </>
  );
}

export default function ProviderPayoutsPage() {
  return <><PageTitle>Earnings & payouts</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Payouts /></Suspense></>;
}
