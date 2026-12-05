import { randomUUID } from "node:crypto";
import { asService, one, type Sql } from "@/server/db";

/** Direct-SQL fixtures for integration tests. Passwords are irrelevant here: sessions aren't used. */
export const uniq = () => randomUUID().slice(0, 8);

export async function makeUser(opts: { role?: string } = {}) {
  return asService(async (sql) => {
    const u = await one<{ id: string; email: string }>(
      sql,
      "insert into users (email, full_name, password_hash) values ($1, $2, 'x') returning id, email",
      [`u-${uniq()}@example.test`, `Test User ${uniq()}`],
    );
    if (opts.role) await sql.query("insert into admin_roles (user_id, role_code) values ($1, $2)", [u!.id, opts.role]);
    return u!;
  });
}

export async function categoryId(sql: Sql, slug: string) {
  return (await one<{ id: string }>(sql, "select id from categories where slug = $1", [slug]))!.id;
}

export type VendorState = { status?: string; subscription?: "active" | "grace" | "lapsed" | "none"; exempt?: boolean };

/** An approved vendor with a store and (by default) an active subscription. */
export async function makeVendor(state: VendorState = {}) {
  const owner = await makeUser();
  return asService(async (sql) => {
    const tag = uniq();
    const v = await one<{ id: string }>(
      sql,
      `insert into vendors (owner_user_id, seller_type, legal_name, trading_name, email, phone, country, address, description, status, subscription_exempt)
       values ($1, 'individual', $2, $2, $3, '+254700000000', 'KE', '{"city":"Nairobi"}', 'Test vendor', $4, $5) returning id`,
      [owner.id, `Vendor ${tag}`, `v-${tag}@example.test`, state.status ?? "approved", state.exempt ?? false],
    );
    await sql.query("insert into vendor_members (vendor_id, user_id) values ($1, $2)", [v!.id, owner.id]);
    const store = await one<{ id: string; slug: string }>(
      sql,
      "insert into stores (vendor_id, slug, name, description) values ($1, $2, $3, 'Test store') returning id, slug",
      [v!.id, `store-${tag}`, `Store ${tag}`],
    );
    const sub = state.subscription ?? "active";
    if (sub !== "none") {
      await sql.query(
        `insert into commerce.subscriptions (vendor_id, plan_id, status, current_period_start, current_period_end, grace_until)
         select $1, id, $2, now() - interval '20 days', $3, $4 from commerce.subscription_plans where code = 'vendor-monthly'`,
        [
          v!.id,
          sub === "active" ? "active" : sub === "grace" ? "grace_period" : "expired",
          sub === "active" ? new Date(Date.now() + 10 * 864e5) : new Date(Date.now() - 864e5),
          sub === "grace" ? new Date(Date.now() + 3 * 864e5) : null,
        ],
      );
    }
    return { id: v!.id, ownerId: owner.id, storeId: store!.id, storeSlug: store!.slug };
  });
}

export async function makeProduct(
  vendor: { id: string; storeId: string },
  opts: { name?: string; category?: string; price?: number | null; compareAt?: number | null; stock?: number; approval?: string; publication?: string; mode?: string; attributes?: Record<string, unknown> } = {},
) {
  return asService(async (sql) => {
    const tag = uniq();
    const p = await one<{ id: string; slug: string }>(
      sql,
      `insert into products (vendor_id, store_id, category_id, name, slug, sku, short_description, description, selling_mode, approval_status, publication_status, published_at, attributes)
       values ($1, $2, $3, $4, $5, $6, 'Short', 'Long description', $7, $8, $9, now(), $10) returning id, slug`,
      [
        vendor.id, vendor.storeId, await categoryId(sql, opts.category ?? "ankle-foot-orthoses"),
        opts.name ?? `Product ${tag}`, `product-${tag}`, `SKU-${tag}`, opts.mode ?? "fixed",
        opts.approval ?? "approved", opts.publication ?? "published", JSON.stringify(opts.attributes ?? {}),
      ],
    );
    const variant = await one<{ id: string }>(
      sql,
      "insert into product_variants (product_id, sku, price_minor, compare_at_minor, stock, is_default) values ($1, $2, $3, $4, $5, true) returning id",
      [p!.id, `SKU-${tag}-STD`, opts.price === undefined ? 250000 : opts.price, opts.compareAt ?? null, opts.stock ?? 5],
    );
    return { id: p!.id, slug: p!.slug, variantId: variant!.id };
  });
}

/** A provider in a profession; `licensed` adds a verified licence (and confirms the licence rule). */
export async function makeProvider(opts: { profession?: string; status?: string; licensed?: boolean; licenceExpires?: string; subscription?: "active" | "grace" | "lapsed" | "none" } = {}) {
  const owner = await makeUser();
  return asService(async (sql) => {
    const tag = uniq();
    const prof = (await one<{ id: string }>(sql, "select id from professions where slug = $1", [opts.profession ?? "physiotherapist"]))!.id;
    const p = (await one<{ id: string; slug: string }>(
      sql,
      `insert into providers (kind, owner_user_id, slug, display_name, legal_name, profession_id, email, phone, country, city, bio, verification_status)
       values ('individual', $1, $2, $3, $3, $4, $5, '+254700000001', 'KE', 'Nairobi', 'Experienced practitioner serving Nairobi and surrounding areas.', $6) returning id, slug`,
      [owner.id, `provider-${tag}`, `Provider ${tag}`, prof, `p-${tag}@example.test`, opts.status ?? "verified"],
    ))!;
    await sql.query("insert into provider_members (provider_id, user_id, role) values ($1, $2, 'owner')", [p.id, owner.id]);
    const sub = opts.subscription ?? "active";
    const [status, end, grace] = { active: ["active", "30 days", null], grace: ["grace_period", "-2 days", "5 days"], lapsed: ["suspended", "-10 days", "-3 days"], none: ["pending_payment", null, null] }[sub];
    await sql.query(
      `insert into commerce.subscriptions (provider_id, plan_id, status, current_period_start, current_period_end, grace_until)
       select $1, id, $2, case when $3::interval is null then null else now() - interval '1 day' end, now() + $3::interval, now() + $4::interval
         from commerce.subscription_plans where code = 'provider-monthly'`, [p.id, status, end, grace]);
    await sql.query("update licence_rules set needs_review = false where profession_id = $1", [prof]);
    if (opts.licensed ?? true) {
      const admin = (await one<{ id: string }>(sql, "select id from users limit 1"))!.id;
      await sql.query(
        `insert into licences (provider_id, profession_id, country, regulator_name, registration_number, issued_on, expires_on, status, verified_at, verified_by, verification_source, evidence_note)
         values ($1, $2, 'KE', 'Test regulator', $3, current_date - 300, $4::date, 'verified', now(), $5, 'Regulator register', 'Listed as active')`,
        [p.id, prof, `REG-${tag}`, opts.licenceExpires ?? new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10), admin],
      );
    }
    // Open every day 08:00-17:00 Nairobi time.
    for (let d = 0; d < 7; d++) await sql.query("insert into availability_rules (provider_id, weekday, start_time, end_time) values ($1, $2, '08:00', '17:00')", [p.id, d]);
    return { id: p.id, slug: p.slug, ownerId: owner.id, professionId: prof };
  });
}

export async function makeService(provider: { id: string }, opts: { category?: string; price?: number; duration?: number; approved?: boolean; regulated?: boolean } = {}) {
  return asService(async (sql) => {
    const tag = uniq();
    const cat = (await one<{ id: string }>(sql, "select id from service_categories where slug = $1", [opts.category ?? "physiotherapy"]))!.id;
    return (await one<{ id: string; slug: string }>(
      sql,
      `insert into services (provider_id, category_id, name, slug, description, delivery_modes, city, price_mode, price_minor, duration_minutes, cancellation_policy, regulated, approval_status)
       values ($1, $2, $3, $4, 'A one-hour assessment and treatment session.', array['in_person'], 'Nairobi', 'fixed', $5, $6, 'Free cancellation 24 hours ahead.', $7, $8) returning id, slug`,
      [provider.id, cat, `Session ${tag}`, `session-${tag}`, opts.price ?? 300000, opts.duration ?? 60, opts.regulated ?? true, opts.approved === false ? "pending" : "approved"],
    ))!;
  });
}
