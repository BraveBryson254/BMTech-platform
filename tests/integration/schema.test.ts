import { describe, expect, it } from "vitest";
import { asService } from "@/server/db";

describe("schema", () => {
  it("migrates and seeds the directive's reference data", async () => {
    const counts = await asService((sql) =>
      sql.query<{ cats: number; subs: number; attrs: number; plan: number; svc: number }>(`
        select (select count(*)::int from categories where parent_id is null) cats,
               (select count(*)::int from categories where parent_id is not null) subs,
               (select count(*)::int from attribute_definitions) attrs,
               (select price_minor from commerce.subscription_plans where code = 'vendor-monthly') plan,
               (select count(*)::int from service_categories) svc`),
    );
    expect(counts[0]).toEqual({ cats: 6, subs: 43, attrs: 33, plan: 1000, svc: 19 });
  });
});
