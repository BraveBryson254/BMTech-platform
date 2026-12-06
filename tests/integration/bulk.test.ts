import { beforeAll, describe, expect, it } from "vitest";
import { asService } from "@/server/db";
import { bulkApprove, bulkVendorProducts } from "@/server/vendors/products";
import { makeProduct, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let reviewerId: string;
beforeAll(async () => {
  reviewerId = (await makeUser({ role: "super_admin" })).id;
});

const state = (ids: string[]) =>
  asService((sql) => sql.query<{ id: string; approval_status: string; publication_status: string }>(
    "select id, approval_status, publication_status from products where id = any($1::uuid[])", [ids]));

describe("bulk product actions", () => {
  it("submits only drafts that are ready and reports the rest", async () => {
    const vendor = await makeVendor({ exempt: true });
    const noPhoto = await makeProduct(vendor, { approval: "draft", publication: "unpublished" });
    const viewer = await actAs(vendor.ownerId);
    const r = await bulkVendorProducts(viewer, [noPhoto.id, "not-a-uuid"], "submit");
    expect(r.done).toBe(0);
    expect(r.skipped).toEqual([expect.objectContaining({ reason: expect.stringMatching(/photo/) })]);
  });

  it("approves pending products in one go and publishes only approved ones", async () => {
    const vendor = await makeVendor({ exempt: true });
    const a = await makeProduct(vendor, { approval: "pending", publication: "unpublished" });
    const b = await makeProduct(vendor, { approval: "pending", publication: "unpublished" });
    const draft = await makeProduct(vendor, { approval: "draft", publication: "unpublished" });

    await actAs(reviewerId);
    const approved = await bulkApprove([a.id, b.id, draft.id]);
    expect(approved.done).toBe(2);
    expect(approved.skipped).toHaveLength(1);
    const notes = await asService((sql) => sql.query<{ title: string }>(
      "select n.title from notifications n join vendor_members m on m.user_id = n.user_id where m.vendor_id = $1 and n.template = 'product.approve'", [vendor.id]));
    expect(new Set(notes.map((n) => n.title))).toEqual(new Set(["2 products approved"]));

    const published = await bulkVendorProducts(await actAs(vendor.ownerId), [a.id, b.id, draft.id], "publish");
    expect(published.done).toBe(2);
    expect(published.skipped[0]!.reason).toMatch(/Only approved/);
    const rows = await state([a.id, b.id, draft.id]);
    expect(rows.filter((r) => r.publication_status === "published").map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("refuses bulk approval without moderation permission", async () => {
    const vendor = await makeVendor();
    const p = await makeProduct(vendor, { approval: "pending", publication: "unpublished" });
    await actAs(vendor.ownerId);
    await expect(bulkApprove([p.id])).rejects.toThrow();
    expect((await state([p.id]))[0]!.approval_status).toBe("pending");
  });
});
