import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Table } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { imageUrl } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { attributesFor, type Category } from "@/server/catalogue/queries";
import { asService, one } from "@/server/db";
import { addAttributeAction, removeAttributeAction, saveCategoryAction } from "../actions";

export const metadata: Metadata = { title: "Edit category · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Editor({ params }: Props) {
  const { id } = await params;
  await requireAdminPage(`/admin/catalogue/${id}`, "catalogue.manage");
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { cat, all, own, inherited } = await asService(async (sql) => {
    const cat = isNew ? null : await one<Category>(sql, "select * from categories where id = $1", [id]);
    const all = await sql.query<{ id: string; name: string; parent_id: string | null }>("select id, name, parent_id from categories order by sort, name");
    const own = isNew ? [] : await sql.query<{ id: string; key: string; label: string; type: string; options: string[] | null; unit: string | null; is_filterable: boolean; is_required: boolean }>(
      "select id, key, label, type, options, unit, is_filterable, is_required from attribute_definitions where category_id = $1 order by sort, label", [id]);
    const inherited = isNew || !cat?.parent_id ? [] : await attributesFor(sql, cat.parent_id);
    return { cat, all, own, inherited };
  });
  if (!isNew && !cat) notFound();
  const parents = all.filter((c) => c.id !== id).map((c) => ({ value: c.id, label: c.parent_id ? `— ${c.name}` : c.name }));
  return (
    <>
      <PageTitle sub={cat ? `/c/${cat.slug}` : undefined}>{cat ? cat.name : "New category"}</PageTitle>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <ActionForm action={saveCategoryAction} submit={cat ? "Save category" : "Create category"} encType="multipart/form-data">
            <input type="hidden" name="id" value={cat?.id ?? ""} />
            <Input label="Name" name="name" defaultValue={cat?.name} required />
            <Input label="Web address (slug)" name="slug" defaultValue={cat?.slug} optional hint="Left blank, it's made from the name." />
            <Select label="Parent category" name="parentId" defaultValue={cat?.parent_id ?? ""} options={parents} placeholder="None (top level)" />
            <TextArea label="Description" name="description" defaultValue={cat?.description ?? ""} optional />
            <Input label="Sort order" name="sort" type="number" min={0} max={999} defaultValue={cat?.sort ?? 0} />
            <div className="grid gap-2">
              {cat?.image_file_id && <img src={imageUrl(cat.image_file_id, 640)!} alt="" className="w-64 rounded-[var(--radius-s)]" />}
              <Input label="Category image" name="image" type="file" accept="image/jpeg,image/png,image/webp" optional hint="Wide photo, at least 400 × 400. Without one, the parent category's photo or a line drawing is shown." />
              <Input label="Photo credit" name="imageCredit" defaultValue={cat?.image_credit ?? ""} optional hint="Required by most free licences, e.g. Photo: Jane Doe, CC BY-SA 4.0, via Wikimedia Commons." />
            </div>
            <Checkbox name="isActive" label="Active (shown in the shop)" defaultChecked={cat?.is_active ?? true} />
            <Checkbox name="isHealthcare" label="Healthcare category (shows fitting guidance)" defaultChecked={cat?.is_healthcare ?? false} />
          </ActionForm>
        </Card>
        {cat && (
          <div className="grid content-start gap-6">
            <Card>
              <h2 className="mb-3 font-semibold">Attributes</h2>
              {inherited.length > 0 && <p className="mb-3 text-[0.88rem] text-ink-muted">Inherited from parent: {inherited.map((a) => a.label).join(", ")}</p>}
              <Table
                head={["Label", "Type", "Filter", ""]}
                empty="No attributes of its own yet."
                rows={own.map((a) => [
                  <span key="l">{a.label}{a.is_required && " *"}<span className="block text-[0.78rem] text-ink-muted">{a.key}{a.unit && ` · ${a.unit}`}</span></span>,
                  <span key="t">{a.type}{a.options && <span className="block text-[0.78rem] text-ink-muted">{a.options.join(", ")}</span>}</span>,
                  a.is_filterable ? "Yes" : "No",
                  <form key="d" action={removeAttributeAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="categoryId" value={cat.id} /><button className="text-[0.85rem] text-[#ff8a8a] hover:underline">Remove</button></form>,
                ])}
              />
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">Add an attribute</h2>
              <ActionForm action={addAttributeAction} submit="Add attribute">
                <input type="hidden" name="categoryId" value={cat.id} />
                <Input label="Label" name="label" required />
                <Select label="Type" name="type" options={[{ value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "boolean", label: "Yes / no" }, { value: "enum", label: "One of a list" }, { value: "multi_enum", label: "Several from a list" }]} />
                <TextArea label="Options" name="options" optional hint="For list types: one option per line." />
                <Input label="Unit" name="unit" optional hint="For example mm, kg, cm." />
                <Checkbox name="isFilterable" label="Shoppers can filter by it" />
                <Checkbox name="isRequired" label="Vendors must fill it in" />
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}

export default function CategoryEditPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Editor {...props} /></Suspense>;
}
