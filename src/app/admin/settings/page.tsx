import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { fmtDateTime, money, toMajorInput } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { CHOICE_SETTINGS, NUMERIC_SETTINGS } from "@/server/admin/settings";
import { asService, one } from "@/server/db";
import { getSetting } from "@/server/settings";
import { SCOPE_LABEL } from "@/server/commission";
import { commissionDecisionAction, planAction, proposeCommissionAction, settingsAction } from "../actions";

export const metadata: Metadata = { title: "Settings · Admin", robots: { index: false } };

async function Settings() {
  const viewer = await requireAdminPage("/admin/settings", "settings.manage");
  const canPropose = viewer.permissions.has("finance.manage");
  const d = await asService(async (sql) => ({
    values: Object.fromEntries(await Promise.all([...NUMERIC_SETTINGS, ...CHOICE_SETTINGS].map(async (s) => [s.key, await getSetting(sql, s.key)] as const))),
    channels: await getSetting(sql, "notifications.channels"),
    keys: { email: !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM), sms: !!(process.env.AT_USERNAME && process.env.AT_API_KEY), whatsapp: !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN) },
    plans: await sql.query<{ code: string; name: string; price_minor: number; currency: string; is_active: boolean }>(
      "select code, name, price_minor, currency, is_active from commerce.subscription_plans where code in ('vendor-monthly', 'provider-monthly') order by audience desc"),
    futureTiers: (await one<{ n: number }>(sql, "select count(*)::int n from commerce.subscription_plans where tier <> 'standard'"))!.n,
    rules: await sql.query<{ id: string; scope: string; target: string | null; rate_bps: number; is_active: boolean; deactivated_at: Date | null; note: string | null; created_at: Date;
      proposer: string | null; approver: string | null; approved_at: Date | null; effective_from: Date; effective_to: Date | null }>(
      `select r.id, r.scope, coalesce(c.name, v.trading_name, sc.name, p.display_name) target, r.rate_bps, r.is_active, r.deactivated_at, r.note, r.created_at,
              coalesce(pu.email, case when r.proposal_source is not null then 'Approved launch proposal' end) proposer, au.email approver, r.approved_at, r.effective_from, r.effective_to
         from commerce.commission_rules r left join categories c on c.id = r.category_id left join vendors v on v.id = r.vendor_id
         left join service_categories sc on sc.id = r.service_category_id left join providers p on p.id = r.provider_id
         left join users pu on pu.id = r.created_by left join users au on au.id = r.approved_by
        order by r.is_active desc, r.deactivated_at nulls first, r.created_at desc limit 50`),
    categories: await sql.query<{ id: string; name: string }>("select id, name from categories where is_active order by name"),
    vendors: await sql.query<{ id: string; trading_name: string }>("select id, trading_name from vendors where status = 'approved' order by trading_name"),
    serviceCategories: await sql.query<{ id: string; name: string }>("select id, name from service_categories where is_active order by sort"),
    providers: await sql.query<{ id: string; display_name: string }>("select id, display_name from providers where verification_status in ('verified', 'renewal_pending') order by display_name"),
    superAdmin: !!(await one(sql, "select 1 from admin_roles where user_id = $1 and role_code = 'super_admin'", [viewer.id])),
    failed: await sql.query<{ channel: string; template: string; last_error: string | null; created_at: Date }>(
      "select channel, template, last_error, created_at from notifications where status = 'failed' order by created_at desc limit 10"),
  }));
  type Rule = (typeof d.rules)[number];
  const now = new Date();
  const state = (r: Rule) => r.is_active
    ? (r.effective_from > now ? "scheduled" : r.effective_to && r.effective_to <= now ? "retired" : "active")
    : r.deactivated_at ? (r.approved_at ? "retired" : "withdrawn") : "awaiting_approval";
  const decide = (r: Rule, decision: string, label: string, variant?: "secondary") => (
    <ActionForm key="x" action={commissionDecisionAction} submit={label} submitVariant={variant}>
      <input type="hidden" name="ruleId" value={r.id} /><input type="hidden" name="decision" value={decision} />
    </ActionForm>
  );
  const who = (email: string | null, at: Date | null) => email && <span className="text-[0.85rem]">{email}<span className="block text-ink-muted">{at && fmtDateTime(at)}</span></span>;

  return (
    <div className="grid gap-10">
      <section>
        <h2 className="mb-1 font-semibold">Commission</h2>
        <p className="mb-4 max-w-3xl text-[0.9rem] text-ink-muted">
          No commission applies until a Super Admin switches a rule on. Finance proposes; only a Super Admin activates.
          The launch rates (10% products and repairs, 12% rehabilitation and home care) are loaded as proposals awaiting validation.
          Overrides beat quotation rules, which beat category rules, which beat the default. Commission is taken from the item or service price only (never delivery, tax or discounts),
          and the rate used is stored on each line, so a change never touches past transactions.
        </p>
        <Table head={["Applies to", "Rate", "State", "From", "Proposed", "Approved", ""]} empty="No commission rules. Nothing carries commission."
          rows={d.rules.map((r) => [
            <span key="t">{SCOPE_LABEL[r.scope]}{r.target && `: ${r.target}`}{r.note && <span className="block text-[0.8rem] text-ink-muted">{r.note}</span>}</span>,
            `${(r.rate_bps / 100).toFixed(2)}%`, <Status key="s" value={state(r)} />,
            <span key="f" className="text-[0.85rem]">{r.approved_at ? fmtDateTime(r.effective_from) : "On approval"}{r.effective_to && <span className="block text-ink-muted">until {fmtDateTime(r.effective_to)}</span>}</span>,
            who(r.proposer, r.created_at) ?? "—", who(r.approver, r.approved_at) ?? "",
            state(r) === "awaiting_approval" ? (d.superAdmin ? decide(r, "approve", "Activate") : <span key="w" className="text-[0.85rem] text-ink-muted">Awaiting Super Admin</span>)
              : r.is_active && state(r) !== "retired" ? decide(r, "deactivate", "Switch off", "secondary") : "",
          ])} />
        {canPropose && (
          <details className="mt-4">
            <summary className="cursor-pointer font-medium">Propose a rule</summary>
            <ActionForm action={proposeCommissionAction} submit="Propose" className="mt-4 max-w-xl">
              <Select label="Applies to" name="scope" options={Object.entries(SCOPE_LABEL).map(([value, label]) => ({ value, label }))} />
              <Select label="Product category" name="categoryId" placeholder="Only for a product category rule" options={d.categories.map((c) => ({ value: c.id, label: c.name }))} />
              <Select label="Vendor" name="vendorId" placeholder="Only for a vendor override" options={d.vendors.map((v) => ({ value: v.id, label: v.trading_name }))} />
              <Select label="Service category" name="serviceCategoryId" placeholder="Only for a service category rule" options={d.serviceCategories.map((c) => ({ value: c.id, label: c.name }))} />
              <Select label="Provider" name="providerId" placeholder="Only for a provider override" options={d.providers.map((p) => ({ value: p.id, label: p.display_name }))} />
              <Input label="Rate (%)" name="rate" inputMode="decimal" hint="Of the item or service price, up to 50%" required />
              <Input label="Starts on" name="effectiveFrom" type="date" optional hint="Leave empty to start when activated" />
              <TextArea label="Note" name="note" rows={2} optional hint="e.g. the decision this follows" />
            </ActionForm>
          </details>
        )}
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Subscription plans</h2>
          <p className="mt-1 text-[0.9rem] text-ink-muted">
            One plan per audience at launch, charged in the checkout currency at the rate under Finance. {d.futureTiers} future tiers (basic, professional, premium) are stored switched off and unpriced until BMTech approves them.
          </p>
          {d.plans.map((p) => (
            <ActionForm key={p.code} action={planAction} submit={`Save ${p.code.startsWith("vendor") ? "vendor" : "provider"} plan`} className="mt-4 border-t border-rule pt-4">
              <input type="hidden" name="plan" value={p.code} />
              <p className="text-[0.92rem]">{p.name}: {money(p.price_minor, p.currency)} a month{p.is_active ? "" : " (switched off)"}</p>
              <Input label={`Monthly price (${p.currency})`} name="price" inputMode="decimal" defaultValue={toMajorInput(p.price_minor)} required />
              <Checkbox name="active" label="New subscriptions and renewals use this plan" defaultChecked={p.is_active} />
            </ActionForm>
          ))}
        </Card>
        <Card>
          <h2 className="font-semibold">Notifications</h2>
          <p className="mt-1 text-[0.9rem] text-ink-muted">
            In-app notifications are always on. A channel without its provider keys records messages as skipped, never as sent.
            People choose topics in their account; SMS and WhatsApp also need their opt-in.
          </p>
          <ActionForm action={settingsAction} submit="Save channels" className="mt-4">
            <input type="hidden" name="channels" value="1" />
            <Checkbox name="email" label={`Email${d.keys.email ? " (Resend connected)" : " (RESEND_API_KEY and EMAIL_FROM not set)"}`} defaultChecked={d.channels.email} />
            <Checkbox name="sms" label={`SMS${d.keys.sms ? " (Africa's Talking connected)" : " (AT_USERNAME and AT_API_KEY not set)"}`} defaultChecked={d.channels.sms} />
            <Checkbox name="whatsapp" label={`WhatsApp${d.keys.whatsapp ? " (WhatsApp Cloud connected; approved templates needed)" : " (WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN not set)"}`} defaultChecked={d.channels.whatsapp} />
          </ActionForm>
          {d.failed.length > 0 && (
            <div className="mt-4">
              <p className="text-[0.88rem] font-medium">Recent failures</p>
              <ul className="mt-1 text-[0.82rem] text-ink-muted">{d.failed.map((f, i) => <li key={i}>{fmtDateTime(f.created_at)}, {f.channel}, {f.template}: {f.last_error}</li>)}</ul>
            </div>
          )}
        </Card>
      </section>

      <section>
        <h2 className="mb-4 font-semibold">Rules and timings</h2>
        <ActionForm action={settingsAction} submit="Save settings" className="max-w-3xl">
          <div className="grid gap-4 sm:grid-cols-2">
            {NUMERIC_SETTINGS.map((s) => <Input key={s.key} label={s.label} name={s.key} inputMode="numeric" defaultValue={String(d.values[s.key])} hint={`${s.unit}, ${s.min}–${s.max}`} required />)}
            {CHOICE_SETTINGS.map((s) => <Select key={s.key} label={s.label} name={s.key} options={s.options} defaultValue={String(d.values[s.key])} />)}
          </div>
          <p className="text-[0.85rem] text-ink-muted">Every change is recorded in the audit log.</p>
        </ActionForm>
      </section>
    </div>
  );
}

export default function SettingsPage() {
  return <><PageTitle>Settings</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Settings /></Suspense></>;
}
