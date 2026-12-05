import { asService } from "@/server/db";

/** GET form: choosing a category reloads the editor with that category's attributes. */
export async function CategoryPicker({ current, action }: { current?: string; action: string }) {
  const cats = await asService((sql) => sql.query<{ id: string; name: string; parent: string | null }>(
    "select c.id, c.name, p.name parent from categories c left join categories p on p.id = c.parent_id where c.is_active and c.parent_id is not null order by p.sort, c.sort"));
  const groups = [...new Set(cats.map((c) => c.parent ?? ""))];
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className="grid flex-1 gap-1.5 text-[0.92rem] font-semibold">
        Category
        <select name="category" defaultValue={current ?? ""} required className="min-h-12 rounded-[var(--radius-s)] border border-rule bg-surface-sunken px-3.5 font-normal text-ink">
          <option value="" disabled>Choose the closest category…</option>
          {groups.map((g) => <optgroup key={g} label={g}>{cats.filter((c) => (c.parent ?? "") === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
        </select>
      </label>
      <button className="min-h-12 rounded-full border border-rule px-5 font-semibold hover:border-accent">{current ? "Change category" : "Continue"}</button>
    </form>
  );
}
