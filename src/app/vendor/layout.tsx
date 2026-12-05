import { Panel } from "@/components/app/Panel";

const NAV = [
  { href: "/vendor", label: "Overview" },
  { href: "/vendor/products", label: "Products" },
  { href: "/vendor/orders", label: "Orders" },
  { href: "/vendor/quotes", label: "Quotation requests" },
  { href: "/vendor/payouts", label: "Earnings & payouts" },
  { href: "/vendor/store", label: "Store settings" },
  { href: "/vendor/subscription", label: "Subscription" },
];

export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return <Panel title="Vendor dashboard" nav={NAV}>{children}</Panel>;
}
