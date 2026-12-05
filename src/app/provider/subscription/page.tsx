import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/Panel";
import { SubscriptionPanel } from "@/components/subscription/SubscriptionPanel";
import { requireProviderPage } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Subscription · Provider", robots: { index: false } };

async function Subscription() {
  const { provider: p } = await requireProviderPage("/provider/subscription");
  if (!["verified", "renewal_pending"].includes(p.verification_status)) {
    return <p className="text-ink-muted">You can subscribe once BMTech has verified your profile.</p>;
  }
  return <SubscriptionPanel subject={{ kind: "provider", id: p.id }} />;
}

export default function ProviderSubscriptionPage() {
  return <><PageTitle>Subscription</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Subscription /></Suspense></>;
}
