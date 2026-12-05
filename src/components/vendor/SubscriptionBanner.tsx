import Link from "next/link";
import { fmtDate } from "@/lib/format";
import type { MyVendor } from "@/server/vendors/queries";

/** The one line every vendor page shows when selling is limited. */
export function VendorBanner({ v }: { v: MyVendor }) {
  const box = "mb-6 rounded-[var(--radius-m)] border px-4 py-3 text-[0.94rem]";
  if (v.status === "pending_review") return <p className={`${box} border-[#f2a93b]`}>Your application is being reviewed. You’ll be notified of the decision.</p>;
  if (v.status === "changes_requested") return <p className={`${box} border-[#f2a93b]`}>BMTech asked for changes: {v.status_reason} <Link href="/sell" className="font-semibold underline">Update your application</Link></p>;
  if (v.status === "rejected") return <p className={`${box} border-[#ff6b6b]`}>Your application was declined: {v.status_reason}</p>;
  if (v.status === "suspended") return <p className={`${box} border-[#ff6b6b]`}>Your store is suspended by BMTech: {v.status_reason} Your products are hidden; your data is kept.</p>;
  if (v.subscription_exempt) return null;
  if (v.sub_status === "grace_period") return <p className={`${box} border-[#f2a93b]`}>Subscription overdue. Products stay visible until {fmtDate(v.grace_until)}. <Link href="/vendor/subscription" className="font-semibold underline">Pay now</Link></p>;
  if (!v.can_sell) return <p className={`${box} border-[#ff6b6b]`}>{v.sub_status === "pending_payment" ? "Pay your first subscription to start selling." : "Your subscription has lapsed, so your products are hidden. Nothing has been deleted."} <Link href="/vendor/subscription" className="font-semibold underline">Go to subscription</Link></p>;
  return null;
}
