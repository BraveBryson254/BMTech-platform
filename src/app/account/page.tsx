import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status } from "@/components/app/Panel";
import { requireViewer } from "@/server/auth/guards";
import { asService, asUser, one } from "@/server/db";

export const metadata: Metadata = { title: "My account", robots: { index: false } };

async function Overview() {
  const viewer = await requireViewer("/account");
  const data = await asUser(viewer.id, async (sql) => {
    const [counts] = await sql.query<{ orders: number; quotes: number; bookings: number }>(
      `select (select count(*)::int from commerce.orders where customer_id = app.uid()) orders,
              (select count(*)::int from commerce.quote_groups where customer_id = app.uid()) quotes,
              (select count(*)::int from commerce.bookings where customer_id = app.uid()) bookings`,
    );
    return counts;
  });
  // Owner columns are not readable by request roles; this lookup is scoped to the viewer.
  const own = await asService((sql) =>
    one<{ vendor: string | null; provider: string | null }>(
      sql,
      `select (select status from vendors where owner_user_id = $1) vendor,
              (select verification_status from providers where owner_user_id = $1) provider`,
      [viewer.id],
    ),
  );
  return (
    <>
      <PageTitle sub={viewer.email}>Hello, {viewer.fullName.split(" ")[0]}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-3">
        <Link href="/account/orders"><Stat label="Orders" value={data.orders} /></Link>
        <Link href="/account/quotes"><Stat label="Quotation requests" value={data.quotes} /></Link>
        <Link href="/account/bookings"><Stat label="Bookings" value={data.bookings} /></Link>
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Selling on BMTech</h2>
          {own?.vendor ? (
            <p className="mt-2 flex items-center gap-2 text-[0.93rem]">Vendor application: <Status value={own?.vendor} /></p>
          ) : (
            <p className="mt-2 text-[0.93rem] text-ink-muted">Open a storefront for your products.</p>
          )}
          <Link href={own?.vendor ? "/vendor" : "/sell"} className="mt-4 inline-block font-semibold text-accent hover:underline">
            {own?.vendor ? "Go to vendor dashboard" : "Apply as a vendor"}
          </Link>
        </Card>
        <Card>
          <h2 className="font-semibold">Professional services</h2>
          {own?.provider ? (
            <p className="mt-2 flex items-center gap-2 text-[0.93rem]">Verification: <Status value={own?.provider} /></p>
          ) : (
            <p className="mt-2 text-[0.93rem] text-ink-muted">List services and take bookings after verification.</p>
          )}
          <Link href={own?.provider ? "/provider" : "/join/provider"} className="mt-4 inline-block font-semibold text-accent hover:underline">
            {own?.provider ? "Go to provider dashboard" : "Join as a provider"}
          </Link>
        </Card>
      </div>
    </>
  );
}

export default function AccountPage() {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Overview /></Suspense>;
}
