import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/Panel";
import { SubscriptionPanel } from "@/components/subscription/SubscriptionPanel";
import { VendorBanner } from "@/components/vendor/SubscriptionBanner";
import { requireVendorPage } from "@/server/vendors/guard";

export const metadata: Metadata = { title: "Subscription · Vendor", robots: { index: false } };

async function Subscription() {
  const { vendor: v } = await requireVendorPage("/vendor/subscription", { approved: true });
  return (
    <>
      <VendorBanner v={v} />
      <SubscriptionPanel subject={{ kind: "vendor", id: v.id }} hasCard={v.has_card} />
    </>
  );
}

export default function SubscriptionPage() {
  return <><PageTitle>Subscription</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Subscription /></Suspense></>;
}
