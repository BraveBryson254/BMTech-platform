import type { CartLine } from "./cart";

export interface StoreGroup { storeId: string; storeName: string; storeSlug: string; delivery: number; lines: CartLine[]; subtotal: number }

/** Group active cart lines by store and total them, the same way checkout does. */
export function summarise(lines: CartLine[]) {
  const active = lines.filter((l) => !l.saved_for_later);
  const groups = new Map<string, StoreGroup>();
  for (const l of active) {
    const g = groups.get(l.store_id) ?? { storeId: l.store_id, storeName: l.store_name, storeSlug: l.store_slug, delivery: l.delivery_fee_minor, lines: [], subtotal: 0 };
    g.lines.push(l);
    if (l.available) g.subtotal += (l.price_minor ?? 0) * l.quantity;
    groups.set(l.store_id, g);
  }
  const list = [...groups.values()];
  const payable = list.filter((g) => g.lines.some((l) => l.available));
  const subtotal = payable.reduce((s, g) => s + g.subtotal, 0);
  const delivery = payable.reduce((s, g) => s + g.delivery, 0);
  return {
    groups: list,
    saved: lines.filter((l) => l.saved_for_later),
    subtotal, delivery, total: subtotal + delivery,
    currency: active[0]?.currency ?? "KES",
    blocked: active.some((l) => !l.available || (l.track_stock && l.stock < l.quantity)),
    count: active.reduce((s, l) => s + l.quantity, 0),
  };
}
