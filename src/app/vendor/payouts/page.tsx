import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input, Select } from "@/components/forms/ActionForm";
import { fmtDate, money } from "@/lib/format";
import { asService } from "@/server/db";
import { getSetting } from "@/server/settings";
import { vendorEarnings } from "@/server/orders/queries";
import { requireVendorPage } from "@/server/vendors/guard";
import { payoutAccountAction } from "../../orders/actions";

export const metadata: Metadata = { title: "Earnings & payouts · Vendor", robots: { index: false } };

const STATES = [
  { key: "in_progress", label: "In progress", note: "Paid orders not yet delivered" },
  { key: "on_hold", label: "On hold", note: "Delivered, inside the hold period" },
  { key: "in_payout", label: "In a payout", note: "Awaiting approval or transfer" },
  { key: "paid", label: "Paid out", note: "Sent to your account" },
];

async function Payouts() {
  const { vendor } = await requireVendorPage("/vendor/payouts", { approved: true });
  const [{ byState, payouts, account }, hold] = await Promise.all([vendorEarnings(vendor.id), asService((sql) => getSetting(sql, "payouts.hold_days_after_delivery"))]);
  const currencies = [...new Set(byState.map((r) => r.currency))];
  const isOwner = vendor.is_owner;
  return (
    <>
      {currencies.length === 0 ? <Card className="mb-6"><p className="text-ink-muted">No earnings yet. They appear here once customers pay for your orders.</p></Card> : currencies.map((c) => (
        <div key={c} className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {STATES.map((s) => <Stat key={s.key} label={s.label} note={s.note} value={money(byState.find((r) => r.currency === c && r.state === s.key)?.amount ?? 0, c)} />)}
        </div>
      ))}
      <p className="mb-8 text-[0.88rem] text-ink-muted">Earnings are what customers paid for your items and delivery, less any BMTech commission. They become payable {hold} days after delivery, if no refund is open, and are sent once BMTech approves the payout.</p>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <h2 className="mb-3 font-semibold">Payouts</h2>
          <Table head={["Payout", "Date", "Amount", "Status"]} empty="No payouts yet."
            rows={payouts.map((p) => [p.number, fmtDate(p.created_at), money(p.amount_minor, p.currency), <span key="s"><Status value={p.status} />{p.failure_reason && <span className="block text-[0.8rem] text-ink-muted">{p.failure_reason}</span>}</span>])} />
        </div>
        <Card>
          <h2 className="font-semibold">Payout account</h2>
          {account ? (
            <p className="mt-2 text-[0.93rem]">{account.method === "mpesa" ? "M-Pesa" : `Bank (${account.bank_code})`} {account.masked_number}<span className="block text-ink-muted">{account.account_name} · updated {fmtDate(account.updated_at)}</span></p>
          ) : <p className="mt-2 text-[0.93rem] text-[#f6c77e]">Add a payout account so BMTech can pay you.</p>}
          {isOwner ? (
            <ActionForm action={payoutAccountAction} submit={account ? "Replace payout account" : "Save payout account"} className="mt-5">
              <Select label="Method" name="method" options={[{ value: "mpesa", label: "M-Pesa" }, { value: "bank", label: "Bank account" }]} defaultValue={account?.method ?? "mpesa"} />
              <Input label="Account name" name="accountName" hint="As registered with M-Pesa or your bank" required />
              <Input label="M-Pesa number or bank account number" name="number" inputMode="numeric" required />
              <Input label="Bank code" name="bankCode" hint="Banks only. Paystack’s code for your bank." optional />
              <p className="text-[0.82rem] text-ink-muted">Stored encrypted. Every member of your store is notified when this changes.</p>
            </ActionForm>
          ) : <p className="mt-4 text-[0.88rem] text-ink-muted">Only the store owner can change payout details.</p>}
        </Card>
      </div>
    </>
  );
}

export default function PayoutsPage() {
  return <><PageTitle>Earnings & payouts</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Payouts /></Suspense></>;
}
