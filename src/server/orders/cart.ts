import "server-only";
import { asService, asUser, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";

export interface CartLine {
  item_id: string;
  variant_id: string;
  quantity: number;
  saved_for_later: boolean;
  product_id: string;
  product_slug: string;
  product_name: string;
  variant_name: string;
  sku: string;
  price_minor: number | null;
  currency: string;
  stock: number;
  track_stock: boolean;
  image_file_id: string | null;
  vendor_id: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  delivery_fee_minor: number;
  /** False when the product was unpublished, its vendor stopped selling, or it became quote-only. */
  available: boolean;
}

const MAX_QTY = 99;

/** The variant as the shopper can see it (RLS decides visibility), or null. */
async function purchasableVariant(viewerId: string, variantId: string) {
  return asUser(viewerId, (sql) =>
    one<{ id: string; price_minor: number | null; stock: number; track_stock: boolean; selling_mode: string; is_active: boolean }>(
      sql,
      `select v.id, v.price_minor, v.stock, v.track_stock, p.selling_mode, v.is_active
         from product_variants v join products p on p.id = v.product_id where v.id = $1`,
      [variantId],
    ),
  );
}

async function cartId(sql: Sql, userId: string): Promise<string> {
  const row = await one<{ id: string }>(
    sql,
    `insert into commerce.carts (user_id) values ($1)
     on conflict (user_id) do update set updated_at = now() returning id`,
    [userId],
  );
  return row!.id;
}

export async function addToCart(viewerId: string, variantId: string, quantity: number): Promise<void> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw new UserError("Choose a quantity between 1 and 99.");
  const v = await purchasableVariant(viewerId, variantId);
  if (!v || !v.is_active) throw new UserError("This item is no longer available.");
  if (v.selling_mode === "quote" || v.price_minor == null) throw new UserError("This item is sold by quotation. Request a quote instead.");
  await asService(async (sql) => {
    const cart = await cartId(sql, viewerId);
    const existing = await one<{ quantity: number; saved_for_later: boolean }>(sql, "select quantity, saved_for_later from commerce.cart_items where cart_id = $1 and variant_id = $2", [cart, variantId]);
    const next = Math.min(MAX_QTY, (existing?.saved_for_later ? 0 : (existing?.quantity ?? 0)) + quantity);
    if (v.track_stock && next > v.stock) {
      throw new UserError(v.stock === 0 ? "This item is out of stock." : `Only ${v.stock} left in stock.`);
    }
    await sql.query(
      `insert into commerce.cart_items (cart_id, variant_id, quantity) values ($1, $2, $3)
       on conflict (cart_id, variant_id) do update set quantity = excluded.quantity, saved_for_later = false, added_at = now()`,
      [cart, variantId, next],
    );
  });
}

/** Change or remove a line; only lines in the viewer's own cart are touched. */
export async function updateCartItem(viewerId: string, itemId: string, change: { quantity?: number; savedForLater?: boolean; remove?: boolean }) {
  await asService(async (sql) => {
    const own = await one<{ variant_id: string }>(
      sql,
      `select i.variant_id from commerce.cart_items i join commerce.carts c on c.id = i.cart_id where i.id = $1 and c.user_id = $2`,
      [itemId, viewerId],
    );
    if (!own) throw new UserError("That item is no longer in your cart.");
    if (change.remove) {
      await sql.query("delete from commerce.cart_items where id = $1", [itemId]);
      return;
    }
    if (change.quantity != null) {
      if (!Number.isInteger(change.quantity) || change.quantity < 1 || change.quantity > MAX_QTY) throw new UserError("Choose a quantity between 1 and 99.");
      const v = await one<{ stock: number; track_stock: boolean }>(sql, "select stock, track_stock from product_variants where id = $1", [own.variant_id]);
      if (v?.track_stock && change.quantity > v.stock) throw new UserError(v.stock === 0 ? "This item is out of stock." : `Only ${v.stock} left in stock.`);
      await sql.query("update commerce.cart_items set quantity = $2 where id = $1", [itemId, change.quantity]);
    }
    if (change.savedForLater != null) await sql.query("update commerce.cart_items set saved_for_later = $2 where id = $1", [itemId, change.savedForLater]);
  });
}

export async function getCart(viewerId: string): Promise<CartLine[]> {
  // Read as service so lines for products that stopped being sold still show (marked unavailable)
  // instead of silently vanishing; scoped to the viewer's own cart.
  return asService((sql) =>
    sql.query<CartLine>(
      `select i.id item_id, i.variant_id, i.quantity, i.saved_for_later,
              p.id product_id, p.slug product_slug, p.name product_name, v.name variant_name, v.sku,
              v.price_minor, p.currency, v.stock, v.track_stock,
              (select file_id from product_images pi where pi.product_id = p.id and pi.moderation = 'approved' order by pi.is_primary desc, pi.sort limit 1) image_file_id,
              p.vendor_id, s.id store_id, s.name store_name, s.slug store_slug, s.delivery_fee_minor,
              (app.product_visible(p) and v.is_active and p.selling_mode <> 'quote' and v.price_minor is not null) available
         from commerce.cart_items i
         join commerce.carts c on c.id = i.cart_id
         join product_variants v on v.id = i.variant_id
         join lateral (select * from products where id = v.product_id) p on true
         join stores s on s.id = p.store_id
        where c.user_id = $1
        order by s.name, i.added_at`,
      [viewerId],
    ),
  );
}
