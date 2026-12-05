import Link from "next/link";
import { imageUrl, money } from "@/lib/format";
import type { CartLine } from "@/server/orders/cart";
import { cartLineAction } from "@/app/cart/actions";

const btn = "min-h-10 rounded-full border border-rule px-4 text-[0.88rem] hover:border-accent";

export function CartLineRow({ l }: { l: CartLine }) {
  const short = l.available && l.track_stock && l.stock < l.quantity;
  return (
    <li className="grid grid-cols-[72px_minmax(0,1fr)] gap-4 py-4 sm:grid-cols-[88px_minmax(0,1fr)_auto]">
      <div className="relative aspect-square overflow-hidden rounded-[var(--radius-s)] bg-surface">
        {l.image_file_id && <img src={imageUrl(l.image_file_id, 320)!} alt="" loading="lazy" className="size-full object-cover" />}
      </div>
      <div className="min-w-0">
        <Link href={`/p/${l.product_slug}`} className="font-semibold hover:underline">{l.product_name}</Link>
        <p className="text-[0.85rem] text-ink-muted">{l.variant_name !== "Default" && `${l.variant_name} · `}SKU {l.sku}</p>
        {!l.available && <p className="mt-1 text-[0.88rem] text-[#ffb3b3]">No longer available. Remove it to check out.</p>}
        {short && <p className="mt-1 text-[0.88rem] text-[#f6c77e]">Only {l.stock} left. Lower the quantity to check out.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!l.saved_for_later && l.available && (
            <form action={cartLineAction} className="flex items-center gap-2">
              <input type="hidden" name="itemId" value={l.item_id} />
              <input type="hidden" name="op" value="qty" />
              <label className="sr-only" htmlFor={`q-${l.item_id}`}>Quantity</label>
              <input id={`q-${l.item_id}`} name="quantity" type="number" min={1} max={99} defaultValue={l.quantity} className="h-10 w-16 rounded-[var(--radius-s)] border border-rule bg-surface px-2 text-center" />
              <button className={btn}>Update</button>
            </form>
          )}
          <form action={cartLineAction}>
            <input type="hidden" name="itemId" value={l.item_id} />
            <button name="op" value={l.saved_for_later ? "unsave" : "save"} className={btn}>{l.saved_for_later ? "Move to cart" : "Save for later"}</button>
          </form>
          <form action={cartLineAction}>
            <input type="hidden" name="itemId" value={l.item_id} />
            <button name="op" value="remove" className={btn}>Remove</button>
          </form>
        </div>
      </div>
      <p className="col-start-2 font-semibold sm:col-start-3 sm:text-right">
        {l.price_minor != null ? money(l.price_minor * l.quantity, l.currency) : "—"}
        {l.quantity > 1 && l.price_minor != null && <span className="block text-[0.8rem] font-normal text-ink-muted">{money(l.price_minor, l.currency)} each</span>}
      </p>
    </li>
  );
}
