import "server-only";
import type { Viewer } from "@/server/auth/session";
import { asService, one } from "@/server/db";

export interface MyVendor {
  id: string;
  status: string;
  status_reason: string | null;
  seller_type: string;
  trading_name: string;
  can_sell: boolean;
  store_id: string | null;
  store_slug: string | null;
  sub_status: string | null;
  current_period_end: Date | null;
  grace_until: Date | null;
  renewal_method: string | null;
  has_card: boolean;
  subscription_exempt: boolean;
  is_owner: boolean;
}

/** The viewer's vendor (owner or staff). Scoped by membership, read as service for private columns. */
export async function myVendor(viewer: Viewer): Promise<MyVendor | null> {
  if (!viewer.vendorIds.length) return null;
  return asService((sql) =>
    one<MyVendor>(
      sql,
      `select v.id, v.status, v.status_reason, v.seller_type, v.trading_name, app.vendor_can_sell(v.id) can_sell, v.subscription_exempt, v.owner_user_id = $2 is_owner,
              s.id store_id, s.slug store_slug, sub.status sub_status, sub.current_period_end, sub.grace_until, sub.renewal_method,
              sub.provider_authorization is not null has_card
         from vendors v left join stores s on s.vendor_id = v.id left join commerce.subscriptions sub on sub.vendor_id = v.id
        where v.id = $1`,
      [viewer.vendorIds[0], viewer.id],
    ),
  );
}
