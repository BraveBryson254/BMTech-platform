import "server-only";
import { one, type Sql } from "@/server/db";

/**
 * Commission resolution. A rule applies only while active and inside its effective window; the rule and rate used
 * are stored on each line, so changing or retiring a rule never alters a past transaction.
 * Commission is charged on the item or service price only: delivery, tax and discounts are excluded.
 */
export interface Commission { minor: number; ruleId: string | null; bps: number | null }

const NONE: Commission = { minor: 0, ruleId: null, bps: null };
const LIVE = "r.is_active and r.effective_from <= $AT and (r.effective_to is null or r.effective_to > $AT)";

function apply(amountMinor: number, rule: { id: string; rate_bps: number; fixed_minor: number } | null): Commission {
  if (!rule || amountMinor <= 0) return NONE;
  // Round half up on the platform's share; never more than the base itself.
  const minor = Math.min(amountMinor, Math.floor((amountMinor * rule.rate_bps + 5000) / 10000) + Number(rule.fixed_minor));
  return { minor, ruleId: rule.id, bps: rule.rate_bps };
}

/** Product line: vendor override, then quotation rule (for accepted quotes), then nearest category, then default. */
export async function productCommission(sql: Sql, o: { vendorId: string; categoryId: string; amountMinor: number; quotation?: boolean; at?: Date }): Promise<Commission> {
  const rule = await one<{ id: string; rate_bps: number; fixed_minor: number }>(
    sql,
    `with recursive up as (select id, parent_id, 0 depth from categories where id = $2
                           union all select c.id, c.parent_id, up.depth + 1 from categories c join up on c.id = up.parent_id)
     select r.id, r.rate_bps, r.fixed_minor from commerce.commission_rules r left join up on up.id = r.category_id
      where ${LIVE.replaceAll("$AT", "$4")}
        and (r.vendor_id = $1 or up.id is not null or r.scope = 'default' or (r.scope = 'quotation' and $3))
      order by case r.scope when 'vendor' then 0 when 'quotation' then 1 when 'category' then 2 else 3 end, up.depth nulls last, r.effective_from desc
      limit 1`,
    [o.vendorId, o.categoryId, !!o.quotation, o.at ?? new Date()],
  );
  return apply(o.amountMinor, rule);
}

/** Booking: provider override, then service category, then default. */
export async function serviceCommission(sql: Sql, o: { providerId: string; serviceCategoryId: string | null; amountMinor: number; at?: Date }): Promise<Commission> {
  const rule = await one<{ id: string; rate_bps: number; fixed_minor: number }>(
    sql,
    `select r.id, r.rate_bps, r.fixed_minor from commerce.commission_rules r
      where ${LIVE.replaceAll("$AT", "$3")}
        and (r.provider_id = $1 or (r.service_category_id = $2) or r.scope = 'default')
      order by case r.scope when 'provider' then 0 when 'service_category' then 1 else 2 end, r.effective_from desc
      limit 1`,
    [o.providerId, o.serviceCategoryId, o.at ?? new Date()],
  );
  return apply(o.amountMinor, rule);
}

/** Commission to reverse for a refund of `refundMinor` out of `totalMinor`, proportional and never more than what is left. */
export function refundShare(commissionMinor: number, totalMinor: number, refundMinor: number, alreadyReversedMinor = 0): number {
  if (totalMinor <= 0) return 0;
  const share = refundMinor >= totalMinor ? commissionMinor : Math.floor((commissionMinor * refundMinor + Math.floor(totalMinor / 2)) / totalMinor);
  return Math.max(0, Math.min(share, commissionMinor - alreadyReversedMinor));
}

/** Rule targets as text for admin screens. */
export const SCOPE_LABEL: Record<string, string> = {
  default: "Everything else",
  category: "Product category",
  vendor: "Vendor override",
  service_category: "Service category",
  provider: "Provider override",
  quotation: "Accepted quotations",
};
