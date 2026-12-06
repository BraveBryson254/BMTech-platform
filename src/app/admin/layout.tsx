import { Suspense } from "react";
import { Panel } from "@/components/app/Panel";
import { getViewer } from "@/server/auth/session";
import type { Permission } from "@/server/auth/guards";

const NAV: { href: string; label: string; perm?: Permission }[] = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/vendors", label: "Vendors", perm: "vendors.review" },
  { href: "/admin/products", label: "Product approvals", perm: "products.moderate" },
  { href: "/admin/providers", label: "Provider verification", perm: "providers.verify" },
  { href: "/admin/services", label: "Service approvals", perm: "services.moderate" },
  { href: "/admin/reviews", label: "Reviews", perm: "reviews.moderate" },
  { href: "/admin/support", label: "Support desk", perm: "support.manage" },
  { href: "/admin/customers", label: "Customers", perm: "customers.manage" },
  { href: "/admin/orders", label: "Orders", perm: "orders.manage" },
  { href: "/admin/quotes", label: "Quotations", perm: "orders.manage" },
  { href: "/admin/bookings", label: "Bookings", perm: "orders.manage" },
  { href: "/admin/finance", label: "Finance", perm: "finance.view" },
  { href: "/admin/subscriptions", label: "Subscriptions", perm: "finance.view" },
  { href: "/admin/analytics", label: "Analytics", perm: "finance.view" },
  { href: "/admin/catalogue", label: "Categories", perm: "catalogue.manage" },
  { href: "/admin/brands", label: "Brands", perm: "catalogue.manage" },
  { href: "/admin/content", label: "Banners & featured", perm: "content.manage" },
  { href: "/admin/videos", label: "Videos", perm: "content.manage" },
  { href: "/admin/settings", label: "Settings", perm: "settings.manage" },
  { href: "/admin/team", label: "Admin team", perm: "admins.manage" },
  { href: "/admin/audit", label: "Audit log", perm: "audit.view" },
];

async function Nav({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  const nav = NAV.filter((n) => !n.perm || viewer?.permissions.has(n.perm));
  return <Panel title="BMTech admin" nav={viewer && viewer.permissions.size > 0 ? nav : []}>{children}</Panel>;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<Panel title="BMTech admin" nav={[]}>{null}</Panel>}><Nav>{children}</Nav></Suspense>;
}
