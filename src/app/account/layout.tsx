import { Panel } from "@/components/app/Panel";

const NAV = [
  { href: "/account", label: "Overview" },
  { href: "/account/orders", label: "Orders" },
  { href: "/account/quotes", label: "Quotations" },
  { href: "/account/bookings", label: "Bookings" },
  { href: "/account/support", label: "Help & support" },
  { href: "/account/notifications", label: "Notifications" },
  { href: "/account/settings", label: "Settings" },
];

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <Panel title="My account" nav={NAV}>{children}</Panel>;
}
