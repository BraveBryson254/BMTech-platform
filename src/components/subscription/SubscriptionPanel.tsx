import { Card, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { subscriptionView, type Subject } from "@/server/subscriptions";
import { paySubscriptionAction, subscriptionChangeAction } from "@/app/subscription/actions";

const STATUS_COPY: Record<string, string> = {
  pending_payment: "Not paid yet",
  active: "Active",
  grace_period: "Renewal overdue (grace period)",
  suspended: "Suspended: unpaid",
  cancelled: "Cancelled",
};

/** Plan, status, payment, cancellation, invoices and status history, for vendors and providers alike. */
export async function SubscriptionPanel({ subject, hasCard }: { subject: Subject; hasCard?: boolean }) {
  const v = await subscriptionView(subject);
  const noun = subject.kind === "vendor" ? "products" : "services";
  if (v.exempt) return <Card>This account doesn’t need a subscription.</Card>;
  if (!v.required) return <Card>BMTech hasn’t switched on provider subscriptions yet. Your services are listed without one.</Card>;
  if (!v.sub) return <Card>No subscription found. Contact BMTech support.</Card>;
  const { sub, quote } = v;
  const end = sub.current_period_end;
  const inWindow = !end || sub.status !== "active" || end.getTime() - new Date().getTime() <= v.renewWindowDays * 864e5;
  const kind = <input type="hidden" name="kind" value={subject.kind} />;
  const card = hasCard ?? Boolean(sub.provider_authorization);

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold">{sub.name}</h2>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <Status value={sub.status} /><span className="text-ink-muted">{STATUS_COPY[sub.status] ?? ""}</span>
          </p>
          {end && <p className="mt-1 text-ink-muted">{sub.status === "active" ? (sub.cancel_at_period_end ? `Ends on ${fmtDate(end)}` : `Paid until ${fmtDate(end)}`) : `Last period ended ${fmtDate(end)}`}</p>}
          {sub.status === "grace_period" && sub.grace_until && <p className="mt-1 text-[#f6c77e]">Your {noun} stay visible until {fmtDate(sub.grace_until)}.</p>}
          <p className="mt-3 text-[0.95rem]">
            {money(sub.price_minor, sub.plan_currency)} a month
            {quote ? <> — charged as <strong>{money(quote.amountMinor, v.currency)}</strong>{quote.rate && <span className="text-ink-muted"> at {quote.rate} {v.currency} per {sub.plan_currency}</span>}</>
              : <span className="block text-[#f6c77e]">BMTech hasn’t published an exchange rate yet, so payment isn’t available. Please check back.</span>}
          </p>
          <p className="mt-2 text-[0.88rem] text-ink-muted">Renewal: {sub.renewal_method === "card_auto" && card ? "automatic, from your saved card" : "you’ll be reminded to pay each month (M-Pesa or card)"}</p>
        </Card>
        <Card>
          {inWindow && quote && !sub.cancel_at_period_end ? (
            <div className="grid gap-4">
              <h2 className="font-semibold">{sub.status === "active" ? "Renew now" : ["suspended", "cancelled"].includes(sub.status) ? "Reactivate" : "Pay subscription"}</h2>
              <ActionForm action={paySubscriptionAction} submit="Pay with M-Pesa or card">
                {kind}
                <fieldset className="grid gap-2 text-[0.95rem]">
                  <legend className="sr-only">Renewal</legend>
                  <label className="flex items-start gap-2"><input type="radio" name="method" value="prompt" defaultChecked className="mt-1 accent-[var(--accent)]" /><span>Pay this month only<span className="block text-[0.85rem] text-ink-muted">We’ll remind you before each renewal.</span></span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="method" value="card_auto" className="mt-1 accent-[var(--accent)]" /><span>Renew automatically by card<span className="block text-[0.85rem] text-ink-muted">Your card is saved by Paystack, not BMTech. Turn it off any time.</span></span></label>
                </fieldset>
              </ActionForm>
              <p className="text-[0.85rem] text-ink-muted">You’ll pay on Paystack’s secure page. Your subscription updates only after Paystack confirms the payment.</p>
            </div>
          ) : (
            <p className="text-ink-muted">{!quote ? "Payment opens once the exchange rate is set." : sub.cancel_at_period_end ? "Your subscription is set to end." : `Your subscription is paid up. Renewal opens ${v.renewWindowDays} days before it ends.`}</p>
          )}
          <div className="mt-5 grid gap-3 border-t border-rule pt-4">
            {sub.renewal_method === "card_auto" && card && (
              <ActionForm action={subscriptionChangeAction} submit="Turn off automatic renewal" submitVariant="secondary">{kind}<input type="hidden" name="op" value="auto_off" /></ActionForm>
            )}
            {sub.status === "active" && sub.cancel_at_period_end && (
              <ActionForm action={subscriptionChangeAction} submit="Keep my subscription" submitVariant="secondary">{kind}<input type="hidden" name="op" value="resume" /></ActionForm>
            )}
            {["active", "grace_period"].includes(sub.status) && !sub.cancel_at_period_end && (
              <details>
                <summary className="cursor-pointer text-[0.92rem] font-semibold text-ink-muted hover:text-ink">Cancel subscription</summary>
                <p className="my-3 text-[0.9rem] text-ink-muted">
                  {sub.status === "active" ? `It runs until ${end ? fmtDate(end) : "the end of the period"}, then your ${noun} are hidden.` : `Your ${noun} are hidden straight away.`}
                  {" "}Orders, bookings, earnings and payouts stay available, and you can come back any time.
                </p>
                <ActionForm action={subscriptionChangeAction} submit="Cancel subscription" submitVariant="secondary">
                  {kind}<input type="hidden" name="op" value="cancel" />
                  <Input label="Reason" name="reason" optional maxLength={500} />
                </ActionForm>
              </details>
            )}
          </div>
        </Card>
      </div>
      <h2 className="mb-3 mt-8 font-semibold">Invoices</h2>
      <Table head={["Invoice", "Period", "Amount", "Status"]} empty="No invoices yet."
        rows={v.invoices.map((i) => [i.number, `${fmtDate(i.period_start)} – ${fmtDate(i.period_end)}`,
          <span key="a">{money(i.amount_minor, i.currency)}<span className="block text-[0.78rem] text-ink-muted">{money(i.reference_amount_minor, i.reference_currency)}{i.fx_rate && ` @ ${Number(i.fx_rate)}`}</span></span>,
          <Status key="s" value={i.status} />])} />
      <h2 className="mb-3 mt-8 font-semibold">History</h2>
      <Table head={["When", "Change"]} empty="No changes yet."
        rows={v.history.map((h) => [fmtDateTime(h.created_at), `${h.from_status ? `${STATUS_COPY[h.from_status] ?? h.from_status} → ` : ""}${STATUS_COPY[h.to_status] ?? h.to_status}`])} />
    </>
  );
}
