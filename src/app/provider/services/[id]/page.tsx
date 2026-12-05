import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm } from "@/components/forms/ActionForm";
import { ServiceFields, type ServiceValues } from "@/components/provider/ServiceFields";
import { asService, one } from "@/server/db";
import { requireProviderPage } from "@/server/providers/queries";
import { serviceAction, serviceActiveAction } from "../../actions";

export const metadata: Metadata = { title: "Service · Provider", robots: { index: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> };

async function Edit({ params, searchParams }: Props) {
  const { id } = await params;
  const { provider } = await requireProviderPage(`/provider/services/${id}`);
  const data = /^[0-9a-f-]{36}$/i.test(id) ? await asService(async (sql) => ({
    s: await one<ServiceValues & { id: string; slug: string; approval_status: string; approval_note: string | null; is_active: boolean; live: boolean }>(sql,
      "select s.*, app.service_visible(s) live from services s where s.id = $1 and s.provider_id = $2", [id, provider.id]),
    categories: await sql.query<{ id: string; name: string }>("select id, name from service_categories where is_active and (profession_id = $1 or profession_id is null) order by sort", [provider.profession_id]),
  })) : null;
  if (!data?.s) notFound();
  const { s, categories } = data;
  return (
    <>
      <PageTitle actions={<Status value={s.approval_status} />} sub={s.live ? "Live: customers can book it." : "Not visible to customers yet."}>{s.name}</PageTitle>
      {(await searchParams).saved && <p role="status" className="mb-6 rounded-[var(--radius-s)] border border-accent px-4 py-3">Saved and sent for review.</p>}
      {s.approval_note && <Card className="mb-6"><p>Reviewer’s note: {s.approval_note}</p></Card>}
      <ActionForm action={serviceActiveAction} submit={s.is_active ? "Pause this service" : "Resume this service"} submitVariant="secondary" className="mb-8">
        <input type="hidden" name="serviceId" value={s.id} /><input type="hidden" name="active" value={s.is_active ? "0" : "1"} />
      </ActionForm>
      <ActionForm action={serviceAction} submit="Save and send for review">
        <input type="hidden" name="serviceId" value={s.id} />
        <ServiceFields s={s} categories={categories} />
        <p className="text-[0.85rem] text-ink-muted">Saving sends the service back for review; it’s hidden until approved again.</p>
      </ActionForm>
    </>
  );
}

export default function EditServicePage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Edit {...props} /></Suspense>;
}
