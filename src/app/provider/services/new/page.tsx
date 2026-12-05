import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/Panel";
import { ActionForm } from "@/components/forms/ActionForm";
import { ServiceFields } from "@/components/provider/ServiceFields";
import { asService } from "@/server/db";
import { requireProviderPage } from "@/server/providers/queries";
import { serviceAction } from "../../actions";

export const metadata: Metadata = { title: "New service · Provider", robots: { index: false } };

async function Form() {
  const { provider } = await requireProviderPage("/provider/services/new");
  const categories = await asService((sql) => sql.query<{ id: string; name: string }>("select id, name from service_categories where is_active and (profession_id = $1 or profession_id is null) order by sort", [provider.profession_id]));
  return <ActionForm action={serviceAction} submit="Submit for review"><ServiceFields categories={categories} /></ActionForm>;
}

export default function NewServicePage() {
  return <><PageTitle sub="BMTech reviews each service before customers see it.">New service</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Form /></Suspense></>;
}
