import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { storeImage } from "@/server/storage";
import { checkbox, intIn, optionalText, parseForm, text } from "@/server/validation";
import { slugify } from "@/lib/format";

const categorySchema = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  parentId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  name: text(2, 80, "Name"),
  slug: z.string().trim().max(70).optional(),
  description: optionalText(400),
  imageCredit: optionalText(300),
  sort: intIn(0, 999, "Sort order").default(0),
  isActive: checkbox,
  isHealthcare: checkbox,
});

export async function saveCategory(data: FormData): Promise<string> {
  const admin = await requirePermission("catalogue.manage");
  const input = parseForm(categorySchema, data);
  const slug = slugify(input.slug || input.name);
  if (!slug) throw new UserError("Enter a name.", { name: "Required." });
  const image = data.get("image");
  try {
    return await asService(async (sql) => {
      if (input.id && input.parentId) {
        // Refuse cycles: the new parent may not be the category itself or one of its descendants.
        const cycle = await one(sql, `with recursive d as (select id from categories where id = $1 union all select c.id from categories c join d on c.parent_id = d.id) select 1 from d where id = $2`, [input.id, input.parentId]);
        if (cycle) throw new UserError("A category can't sit inside itself.", { parentId: "Choose another parent." });
      }
      const imageId = image instanceof File && image.size > 0 ? await storeImage(sql, image, { ownerId: admin.id, purpose: "category", shape: "landscape" }) : undefined;
      const before = input.id ? await one(sql, "select * from categories where id = $1", [input.id]) : null;
      const row = await one<{ id: string }>(
        sql,
        input.id
          ? `update categories set parent_id = $2, name = $3, slug = $4, description = $5, sort = $6, is_active = $7, is_healthcare = $8,
               image_file_id = coalesce($9, image_file_id), image_credit = $10 where id = $1 returning id`
          : `insert into categories (id, parent_id, name, slug, description, sort, is_active, is_healthcare, image_file_id, image_credit)
             values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
        [input.id ?? null, input.parentId ?? null, input.name, slug, input.description, input.sort, input.isActive, input.isHealthcare, imageId ?? null, input.imageCredit],
      );
      if (!row) throw new UserError("That category no longer exists.");
      await audit(sql, { actorId: admin.id, action: input.id ? "category.updated" : "category.created", targetType: "category", targetId: row.id, before, after: { ...input, slug } });
      return row.id;
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new UserError("Another category already uses that web address.", { slug: "Choose a different slug." });
    throw err;
  }
}

const attributeSchema = z.object({
  categoryId: z.string().uuid(),
  label: text(2, 60, "Label"),
  key: z.string().trim().optional(),
  type: z.enum(["text", "number", "boolean", "enum", "multi_enum"], { message: "Choose a type." }),
  options: z.string().max(2000).optional(),
  unit: optionalText(16),
  isFilterable: checkbox,
  isRequired: checkbox,
  sort: intIn(0, 999, "Sort order").default(0),
});

export async function addAttribute(data: FormData): Promise<void> {
  const admin = await requirePermission("catalogue.manage");
  const input = parseForm(attributeSchema, data);
  const key = (input.key || slugify(input.label)).replace(/-/g, "_");
  if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new UserError("Keys use lowercase letters, digits and underscores.", { key: "Invalid key." });
  const options = input.type === "enum" || input.type === "multi_enum"
    ? [...new Set((input.options ?? "").split(/\n|,/).map((o) => o.trim()).filter(Boolean))]
    : null;
  if (options && options.length < 2) throw new UserError("List at least two options, one per line.", { options: "Add options." });
  try {
    await asService(async (sql) => {
      await sql.query(
        `insert into attribute_definitions (category_id, key, label, type, options, unit, is_filterable, is_required, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [input.categoryId, key, input.label, input.type, options && JSON.stringify(options), input.unit, input.isFilterable, input.isRequired, input.sort],
      );
      await audit(sql, { actorId: admin.id, action: "attribute.created", targetType: "category", targetId: input.categoryId, after: { key, ...input, options } });
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new UserError("This category already has an attribute with that key.", { key: "Already used." });
    throw err;
  }
}

export async function removeAttribute(id: string): Promise<void> {
  const admin = await requirePermission("catalogue.manage");
  await asService(async (sql) => {
    const before = await one(sql, "delete from attribute_definitions where id = $1 returning *", [id]);
    if (before) await audit(sql, { actorId: admin.id, action: "attribute.deleted", targetType: "attribute", targetId: id, before, reason: "Existing product values are kept but no longer shown or filtered." });
  });
}

export async function saveBrand(data: FormData): Promise<void> {
  const admin = await requirePermission("catalogue.manage");
  const name = parseForm(z.object({ name: text(2, 80, "Brand name") }), data).name;
  try {
    await asService(async (sql) => {
      const row = await one<{ id: string }>(sql, "insert into brands (name, slug) values ($1, $2) returning id", [name, slugify(name)]);
      await audit(sql, { actorId: admin.id, action: "brand.created", targetType: "brand", targetId: row!.id, after: { name } });
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new UserError("That brand already exists.", { name: "Already listed." });
    throw err;
  }
}

export async function setBrandActive(id: string, active: boolean): Promise<void> {
  const admin = await requirePermission("catalogue.manage");
  await asService(async (sql) => {
    await sql.query("update brands set is_active = $2 where id = $1", [id, active]);
    await audit(sql, { actorId: admin.id, action: active ? "brand.activated" : "brand.deactivated", targetType: "brand", targetId: id });
  });
}
