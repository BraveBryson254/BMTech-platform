import { Panel } from "@/components/app/Panel";

const NAV = [
  { href: "/provider", label: "Overview" },
  { href: "/provider/services", label: "Services" },
  { href: "/provider/availability", label: "Opening hours" },
  { href: "/provider/bookings", label: "Bookings" },
  { href: "/provider/payouts", label: "Earnings & payouts" },
  { href: "/provider/subscription", label: "Subscription" },
];

export default function ProviderLayout({ children }: { children: React.ReactNode }) {
  return <Panel title="Provider dashboard" nav={NAV}>{children}</Panel>;
}
