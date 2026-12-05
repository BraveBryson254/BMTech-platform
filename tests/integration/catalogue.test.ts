import { describe, expect, it } from "vitest";
import { asUser } from "@/server/db";
import { attributesFor, categoryBySlug, productBySlug, searchProducts } from "@/server/catalogue/queries";
import { addToCart, getCart } from "@/server/orders/cart";
import { asService } from "@/server/db";
import { makeProduct, makeUser, makeVendor, uniq } from "../helpers/fixtures";

describe("catalogue visibility (RLS)", () => {
  it("shows approved, published products of vendors who can sell — and nothing else", async () => {
    const word = `zeta${uniq()}`;
    const good = await makeVendor();
    const grace = await makeVendor({ subscription: "grace" });
    const exempt = await makeVendor({ subscription: "none", exempt: true });
    const lapsed = await makeVendor({ subscription: "lapsed" });
    const unsubscribed = await makeVendor({ subscription: "none" });
    const suspended = await makeVendor({ status: "suspended" });

    const visible = [
      await makeProduct(good, { name: `${word} good` }),
      await makeProduct(grace, { name: `${word} grace` }),
      await makeProduct(exempt, { name: `${word} exempt` }),
    ];
    const hidden = [
      await makeProduct(good, { name: `${word} draft`, approval: "draft", publication: "unpublished" }),
      await makeProduct(good, { name: `${word} pending`, approval: "pending", publication: "unpublished" }),
      await makeProduct(good, { name: `${word} archived`, publication: "archived" }),
      await makeProduct(lapsed, { name: `${word} lapsed` }),
      await makeProduct(unsubscribed, { name: `${word} unsubscribed` }),
      await makeProduct(suspended, { name: `${word} suspended` }),
    ];

    for (const viewer of [null, (await makeUser()).id]) {
      const res = await searchProducts(viewer, { q: word, pageSize: 50 });
      expect(res.items.map((i) => i.id).sort()).toEqual(visible.map((p) => p.id).sort());
      expect(res.total).toBe(3);
      for (const p of hidden) expect(await productBySlug(viewer, p.slug)).toBeNull();
    }
    // The vendor's own team still sees its draft (dashboard preview), never another vendor's.
    expect(await productBySlug(good.ownerId, hidden[0].slug)).not.toBeNull();
    expect(await productBySlug(lapsed.ownerId, hidden[0].slug)).toBeNull();
  });

  it("filters by descendant category, price, stock, offers and attributes; facets count", async () => {
    const v = await makeVendor();
    const word = `kappa${uniq()}`;
    const a = await makeProduct(v, { name: `${word} A`, price: 100000, stock: 0, attributes: { side: "Left" } });
    const b = await makeProduct(v, { name: `${word} B`, price: 300000, compareAt: 400000, attributes: { side: "Right" } });
    await makeProduct(v, { name: `${word} C`, category: "wheelchairs", price: 500000 });

    const cat = await categoryBySlug(null, "ankle-foot-orthoses");
    const attrs = cat!.attributes;
    const inOrthotics = await searchProducts(null, { q: word, category: "orthotics" }, attrs);
    expect(inOrthotics.total).toBe(2);
    expect((await searchProducts(null, { q: word, minPrice: 200000 })).items.map((i) => i.id)).toEqual(
      expect.arrayContaining([b.id]),
    );
    expect((await searchProducts(null, { q: word, maxPrice: 200000 })).items.map((i) => i.id)).toEqual([a.id]);
    expect((await searchProducts(null, { q: word, inStock: true, category: "orthotics" })).items.map((i) => i.id)).toEqual([b.id]);
    expect((await searchProducts(null, { q: word, offers: true })).items.map((i) => i.id)).toEqual([b.id]);
    if (attrs.some((x) => x.key === "side")) {
      const left = await searchProducts(null, { q: word, category: "orthotics", attrs: { side: ["left"] } }, attrs);
      expect(left.items.map((i) => i.id)).toEqual([a.id]);
      const facet = left.facets.find((f) => f.key === "side");
      expect(facet?.values.map((x) => x.value).sort()).toEqual(["Left", "Right"]);
    }
    const sorted = await searchProducts(null, { q: word, sort: "price_desc" });
    expect(sorted.items[0].price_minor).toBe(500000);
  });

  it("subcategories inherit the parent's attribute schema", async () => {
    const parent = await asService(async (sql) => (await sql.query<{ id: string }>("select id from categories where slug = 'orthotics'"))[0].id);
    const child = await asService(async (sql) => (await sql.query<{ id: string }>("select id from categories where slug = 'ankle-foot-orthoses'"))[0].id);
    const p = await asService((sql) => attributesFor(sql, parent));
    const c = await asService((sql) => attributesFor(sql, child));
    for (const key of p.map((x) => x.key)) expect(c.map((x) => x.key)).toContain(key);
  });

  it("request roles cannot read vendors' private details or write products directly", async () => {
    const v = await makeVendor();
    const other = await makeUser();
    await expect(asUser(other.id, (sql) => sql.query("select legal_name, phone from vendors where id = $1", [v.id]))).rejects.toThrow(/permission/);
    await expect(asUser(null, (sql) => sql.query("select password_hash from users limit 1"))).rejects.toThrow(/permission/);
    const p = await makeProduct(v);
    const res = await asUser(other.id, (sql) => sql.query("update products set name = 'hijack' where id = $1 returning id", [p.id]).catch(() => []));
    expect(res).toEqual([]);
  });
});

describe("cart", () => {
  it("adds purchasable variants, enforces stock, and refuses hidden or quote-only items", async () => {
    const v = await makeVendor();
    const shopper = await makeUser();
    const p = await makeProduct(v, { stock: 3 });
    await addToCart(shopper.id, p.variantId, 2);
    await expect(addToCart(shopper.id, p.variantId, 2)).rejects.toThrow(/Only 3 left/);
    const quote = await makeProduct(v, { mode: "quote", price: null });
    await expect(addToCart(shopper.id, quote.variantId, 1)).rejects.toThrow(/quotation/);
    const lapsed = await makeVendor({ subscription: "lapsed" });
    const gone = await makeProduct(lapsed);
    await expect(addToCart(shopper.id, gone.variantId, 1)).rejects.toThrow(/no longer available/);
    const lines = await getCart(shopper.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 2, available: true });
    expect(await getCart((await makeUser()).id)).toEqual([]);
  });
});
