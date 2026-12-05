import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { storeImage } from "@/server/storage";
import { optionalText, parseForm, text } from "@/server/validation";

/** A datetime-local value is Nairobi wall-clock time. */
const nairobi = (v?: string) => (v ? new Date(/(Z|[+-]\d\d:\d\d)$/i.test(v) ? v : `${v.length === 16 ? `${v}:00` : v}+03:00`) : null);

const bannerSchema = z.object({
  title: text(3, 80, "Title"),
  subtitle: optionalText(160),
  link: z.string().trim().regex(/^(\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/, "Use a site path like /shop or an https:// link."),
  sort: z.coerce.number().int().min(0).max(999).default(0),
  startsAt: z.string().optional().transform(nairobi),
  endsAt: z.string().optional().transform(nairobi),
});

export async function saveBanner(id: string | null, data: FormData): Promise<void> {
  const admin = await requirePermission("content.manage");
  const b = parseForm(bannerSchema, data);
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) throw new UserError("Please check the highlighted fields.", { endsAt: "Must be after the start." });
  const image = data.get("image");
  await asService(async (sql) => {
    const imageId = image instanceof File && image.size > 0 ? await storeImage(sql, image, { ownerId: admin.id, purpose: "banner", shape: "cover" }) : null;
    const row = id
      ? await one<{ id: string }>(sql, "update banners set title = $2, subtitle = $3, link = $4, sort = $5, starts_at = $6, ends_at = $7, image_file_id = coalesce($8, image_file_id) where id = $1 returning id",
          [id, b.title, b.subtitle, b.link, b.sort, b.startsAt, b.endsAt, imageId])
      : await one<{ id: string }>(sql, "insert into banners (title, subtitle, link, sort, starts_at, ends_at, image_file_id) values ($1, $2, $3, $4, $5, $6, $7) returning id",
          [b.title, b.subtitle, b.link, b.sort, b.startsAt, b.endsAt, imageId]);
    if (!row) throw new UserError("Banner not found.");
    await audit(sql, { actorId: admin.id, action: id ? "banner.update" : "banner.create", targetType: "banner", targetId: row.id, after: b });
  });
}

export async function setBannerActive(id: string, active: boolean): Promise<void> {
  const admin = await requirePermission("content.manage");
  await asService(async (sql) => {
    if (!(await one(sql, "update banners set is_active = $2 where id = $1 returning id", [id, active]))) throw new UserError("Banner not found.");
    await audit(sql, { actorId: admin.id, action: active ? "banner.show" : "banner.hide", targetType: "banner", targetId: id });
  });
}

const FEATURE_SOURCES = {
  product: "select p.id from products p where p.slug = $1 and app.product_visible(p)",
  store: "select s.vendor_id id from stores s where s.slug = $1 and app.vendor_can_sell(s.vendor_id)",
  provider: "select id from providers where slug = $1 and app.provider_listable(id)",
  service: "select s.id from services s where s.slug = $1 and app.service_visible(s)",
} as const;
export type FeatureKind = keyof typeof FEATURE_SOURCES;

/** Feature a live item by its slug or page address. Only items that are live may be featured. */
export async function addFeatured(kind: FeatureKind, ref: string, sort: number): Promise<void> {
  const admin = await requirePermission("content.manage");
  if (!(kind in FEATURE_SOURCES)) throw new UserError("Unknown kind.");
  const slug = ref.trim().replace(/^https?:\/\/[^/]+/, "").replace(/^\/(p|store|providers|services)\//, "").replace(/[/?#].*$/, "");
  await asService(async (sql) => {
    const item = await one<{ id: string }>(sql, FEATURE_SOURCES[kind], [slug]);
    if (!item) throw new UserError("No live item matches that address.", { ref: "Not found, or not live." });
    await sql.query("insert into featured_items (kind, ref_id, sort) values ($1, $2, $3) on conflict (kind, ref_id) do update set sort = excluded.sort", [kind, item.id, sort]);
    await audit(sql, { actorId: admin.id, action: "featured.add", targetType: kind, targetId: item.id });
  });
}

export async function removeFeatured(kind: FeatureKind, refId: string): Promise<void> {
  const admin = await requirePermission("content.manage");
  await asService(async (sql) => {
    await sql.query("delete from featured_items where kind = $1 and ref_id = $2", [kind, refId]);
    await audit(sql, { actorId: admin.id, action: "featured.remove", targetType: kind, targetId: refId });
  });
}
