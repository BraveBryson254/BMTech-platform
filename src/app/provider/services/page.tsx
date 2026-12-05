import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { money } from "@/lib/format";
import { asService } from "@/server/db";
import { requireProviderPage } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Services · Provider", robots: { index: false } };

async function List() {
  const { provider } = await requireProviderPage("/provider/services");
  const rows = await asService((sql) => sql.query<{ id: string; name: string; price_mode: string; price_minor: number | null; currency: string; approval_status: string; is_active: boolean; live: boolean; regulated: boolean }>(
    "select s.id, s.name, s.price_mode, s.price_minor, s.currency, s.approval_status, s.is_active, app.service_visible(s) live, s.regulated from services s where s.provider_id = $1 order by s.created_at desc", [provider.id]));
  return (
    <Table head={["Service", "Price", "Review", "Visible to customers"]} empty="No services yet. Add your first one."
      rows={rows.map((s) => [
        <Link key="n" href={`/provider/services/${s.id}`} className="font-semibold hover:underline">{s.name}</Link>,
        s.price_mode === "quote" ? "On request" : money(s.price_minor, s.currency), <Status key="a" value={s.approval_status} />,
        s.live ? "Yes" : <span key="v" className="text-ink-muted">No{!s.is_active ? " (paused)" : s.regulated && !provider.licensed ? " (needs a current verified licence)" : !provider.listable ? " (profile not verified)" : ""}</span>,
      ])} />
  );
}

export default function ProviderServicesPage() {
  return <><PageTitle actions={<Link href="/provider/services/new" className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 font-semibold text-accent-ink">Add service</Link>}>Services</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
